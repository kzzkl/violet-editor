#pragma once

#include "common/dictionary.hpp"
#include <cstdint>
#include <functional>
#include <mutex>
#include <queue>
#include <string>
#include <unordered_map>

namespace violet::editor
{
class rpc_server
{
public:
    using method_handler = std::function<violet::dictionary(const violet::dictionary&)>;
    using reply_callback = std::function<void(const std::string&)>;

    explicit rpc_server(std::uint16_t port);
    ~rpc_server();

    bool start();
    void stop();

    void register_method(std::string method, method_handler handler);

    // Enqueues raw JSON-RPC 2.0 text from IO thread for safe execution on the main thread.
    void enqueue_raw_message(std::string payload, reply_callback reply);

    // Must be called on the engine main thread at frame boundary (PreUpdate).
    void pump_main_thread();

    void broadcast_notification(const std::string& method, const violet::dictionary& params);

private:
    struct pending_message
    {
        std::string payload;
        reply_callback reply;
    };

    std::uint16_t m_port{9420};
    bool m_running{false};

    std::unordered_map<std::string, method_handler> m_handlers;
    std::mutex m_queue_mutex;
    std::queue<pending_message> m_queue;
};
} // namespace violet::editor
