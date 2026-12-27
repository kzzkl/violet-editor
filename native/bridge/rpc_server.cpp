#include "bridge/rpc_server.hpp"
#include "common/log.hpp"

namespace violet::editor
{
rpc_server::rpc_server(std::uint16_t port)
    : m_port(port)
{
}

rpc_server::~rpc_server()
{
    stop();
}

bool rpc_server::start()
{
    if (m_running)
    {
        return true;
    }

#if defined(VIOLET_EDITOR_ENABLE_WS)
    violet::log::info("[editor/rpc] Starting WebSocket JSON-RPC server on port {}.", m_port);
    // Phase 2: Bind ix::WebSocketServer on 127.0.0.1:m_port and forward messages to
    // enqueue_raw_message().
#else
    violet::log::warn(
        "[editor/rpc] Built with VIOLET_EDITOR_ENABLE_WS=OFF; WebSocket server disabled (port={}).",
        m_port);
#endif

    m_running = true;
    return true;
}

void rpc_server::stop()
{
    if (!m_running)
    {
        return;
    }

    m_running = false;
}

void rpc_server::register_method(std::string method, method_handler handler)
{
    m_handlers[std::move(method)] = std::move(handler);
}

void rpc_server::enqueue_raw_message(std::string payload, reply_callback reply)
{
    std::scoped_lock lock(m_queue_mutex);
    m_queue.push({
        .payload = std::move(payload),
        .reply = std::move(reply),
    });
}

void rpc_server::pump_main_thread()
{
    std::queue<pending_message> local_queue;
    {
        std::scoped_lock lock(m_queue_mutex);
        std::swap(local_queue, m_queue);
    }

    while (!local_queue.empty())
    {
        pending_message msg = std::move(local_queue.front());
        local_queue.pop();

        violet::dictionary response = {{"jsonrpc", "2.0"}};

        try
        {
            violet::dictionary request = violet::dictionary::parse(msg.payload);
            const std::string method = request.value("method", std::string{});

            if (request.contains("id"))
            {
                response["id"] = request["id"];
            }

            auto iter = m_handlers.find(method);
            if (iter == m_handlers.end())
            {
                response["error"] = {
                    {"code", -32601},
                    {"message", "Method not found: " + method},
                };
            }
            else
            {
                violet::dictionary params =
                    request.contains("params") ? request["params"] : violet::dictionary::object();
                response["result"] = iter->second(params);
            }
        }
        catch (const std::exception& ex)
        {
            response["error"] = {
                {"code", -32700},
                {"message", ex.what()},
            };
        }

        if (msg.reply && response.contains("id"))
        {
            msg.reply(response.dump());
        }
    }
}

void rpc_server::broadcast_notification(const std::string& method, const violet::dictionary& params)
{
    (void)method;
    (void)params;
#if defined(VIOLET_EDITOR_ENABLE_WS)
    // Phase 2: Broadcast JSON-RPC notification payload to connected WebSocket clients.
#endif
}
} // namespace violet::editor
