import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketTransport } from '@/protocol/client';

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  static instances: FakeWebSocket[] = [];

  readonly url: string;
  readyState: number = FakeWebSocket.CONNECTING;
  sent: string[] = [];

  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    if (this.readyState === FakeWebSocket.CLOSED) {
      return;
    }
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({} as CloseEvent);
  }

  triggerOpen(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.({} as Event);
  }

  triggerMessage(payload: string): void {
    this.onmessage?.({ data: payload } as MessageEvent);
  }
}

describe('WebSocketTransport', () => {
  const originalWebSocket = globalThis.WebSocket;

  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
  });

  afterEach(() => {
    vi.stubGlobal('WebSocket', originalWebSocket);
    vi.useRealTimers();
  });

  it('rejects requests issued before the WebSocket is open', async () => {
    const transport = new WebSocketTransport('ws://127.0.0.1:9420');
    await expect(transport.request('scene.getHierarchy')).rejects.toThrow(/not connected/i);
  });

  it('correlates JSON-RPC 2.0 requests with responses and surfaces RPC errors', async () => {
    const transport = new WebSocketTransport('ws://127.0.0.1:9420');
    const statuses: boolean[] = [];
    transport.onStatusChange((connected) => statuses.push(connected));

    const connectPromise = transport.connect();
    expect(FakeWebSocket.instances).toHaveLength(1);
    const socket = FakeWebSocket.instances[0];
    socket.triggerOpen();
    await connectPromise;

    expect(statuses).toEqual([true]);

    const okPromise = transport.request<{ ok: boolean }>('editor.undo');
    const errPromise = transport.request('missing.method', { foo: 1 });

    expect(socket.sent).toHaveLength(2);
    expect(JSON.parse(socket.sent[0])).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'editor.undo',
      params: {},
    });
    expect(JSON.parse(socket.sent[1])).toEqual({
      jsonrpc: '2.0',
      id: 2,
      method: 'missing.method',
      params: { foo: 1 },
    });

    socket.triggerMessage(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { ok: true } }));
    socket.triggerMessage(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        error: { code: -32601, message: 'Method not found' },
      }),
    );

    await expect(okPromise).resolves.toEqual({ ok: true });
    await expect(errPromise).rejects.toThrow('Method not found');

    transport.disconnect();
  });

  it('dispatches server push notifications and ignores malformed frames', async () => {
    const transport = new WebSocketTransport('ws://127.0.0.1:9420');
    const received: unknown[] = [];
    const unsubscribe = transport.onNotification('profiler.frame', (params) =>
      received.push(params),
    );

    const connectPromise = transport.connect();
    const socket = FakeWebSocket.instances[0];
    socket.triggerOpen();
    await connectPromise;

    socket.triggerMessage('{not-valid-json');
    socket.triggerMessage(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'profiler.frame',
        params: { frameIndex: 7 },
      }),
    );

    unsubscribe();
    socket.triggerMessage(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'profiler.frame',
        params: { frameIndex: 8 },
      }),
    );

    expect(received).toEqual([{ frameIndex: 7 }]);
    transport.disconnect();
  });

  it('rejects in-flight requests on close, reconnects automatically, and stops after disconnect()', async () => {
    const transport = new WebSocketTransport('ws://127.0.0.1:9420');
    const connectPromise = transport.connect();
    const firstSocket = FakeWebSocket.instances[0];
    firstSocket.triggerOpen();
    await connectPromise;

    const pendingReq = transport.request('scene.getHierarchy');
    firstSocket.close();

    await expect(pendingReq).rejects.toThrow('WebSocket disconnected');

    vi.advanceTimersByTime(2000);
    expect(FakeWebSocket.instances).toHaveLength(2);

    transport.disconnect();
    vi.advanceTimersByTime(5000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });
});
