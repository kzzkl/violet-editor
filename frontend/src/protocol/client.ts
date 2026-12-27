import type { EditorTransport } from './types';

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

export class WebSocketTransport implements EditorTransport {
  readonly mode = 'live' as const;

  private ws: WebSocket | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (reason: Error) => void }
  >();
  private statusListeners = new Set<(connected: boolean) => void>();
  private notificationListeners = new Map<string, Set<(params: unknown) => void>>();
  private reconnectTimer: number | null = null;
  private disposed = false;

  constructor(private readonly url: string = 'ws://127.0.0.1:9420') {}

  connect(): Promise<void> {
    this.disposed = false;

    return new Promise((resolve) => {
      const openSocket = () => {
        if (this.disposed) {
          return;
        }

        const socket = new WebSocket(this.url);
        this.ws = socket;

        socket.onopen = () => {
          this.emitStatus(true);
          resolve();
        };

        socket.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data)) as JsonRpcResponse;
            if (typeof msg.id === 'number') {
              const entry = this.pending.get(msg.id);
              if (entry) {
                this.pending.delete(msg.id);
                if (msg.error) {
                  entry.reject(new Error(msg.error.message));
                } else {
                  entry.resolve(msg.result);
                }
              }
            } else if (msg.method) {
              const listeners = this.notificationListeners.get(msg.method);
              listeners?.forEach((cb) => cb(msg.params));
            }
          } catch {
            // Ignore malformed JSON frames.
          }
        };

        socket.onclose = () => {
          this.emitStatus(false);
          for (const [, entry] of this.pending) {
            entry.reject(new Error('WebSocket disconnected'));
          }
          this.pending.clear();

          if (!this.disposed) {
            this.reconnectTimer = window.setTimeout(openSocket, 2000);
          }
        };

        socket.onerror = () => {
          socket.close();
        };
      };

      openSocket();
    });
  }

  disconnect(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }

  onStatusChange(cb: (connected: boolean) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  onNotification(method: string, cb: (params: unknown) => void): () => void {
    let set = this.notificationListeners.get(method);
    if (!set) {
      set = new Set();
      this.notificationListeners.set(method, set);
    }
    set.add(cb);
    return () => set?.delete(cb);
  }

  request<TResult = unknown>(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<TResult> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`Cannot invoke ${method}: WebSocket not connected`));
    }

    const id = this.nextId++;
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      id,
      method,
      params,
    });

    return new Promise<TResult>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as TResult),
        reject,
      });
      this.ws?.send(payload);
    });
  }

  private emitStatus(connected: boolean): void {
    this.statusListeners.forEach((cb) => cb(connected));
  }
}
