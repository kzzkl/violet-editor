#include "app/editor_app.hpp"
#include "bridge/rpc_server.hpp"
#include "cef/cef_overlay_system.hpp"
#include "commands/command_history.hpp"
#include "common/log.hpp"
#include "core/engine.hpp"
#include "graphics/graphics_system.hpp"
#include "render/editor_viewport_manager.hpp"
#include "scene/scene_system.hpp"
#include "scene/transform_system.hpp"
#include "window/window_system.hpp"

namespace violet::editor
{
namespace
{
class editor_runtime_system : public violet::system
{
public:
    explicit editor_runtime_system(editor_launch_options options)
        : system("editor_runtime"),
          m_options(std::move(options))
    {
    }

    void install(violet::application& app) override
    {
        app.install<violet::window_system>();
        app.install<violet::scene_system>();
        app.install<violet::transform_system>();
        app.install<violet::graphics_system>();
    }

    bool initialize(const violet::dictionary& config) override
    {
        (void)config;

        auto& window = get_system<violet::window_system>();
        window.set_title("Violet Editor");

        m_rpc_server = std::make_unique<rpc_server>(m_options.ws_port);
        register_builtin_rpc_methods();
        m_rpc_server->start();

        m_cef_overlay = std::make_unique<cef_overlay_system>();
        const auto window_size = window.get_window_size();
        m_cef_overlay->initialize({
            .initial_url = m_options.dev_url.empty() ? "violet-ui://app/index.html" :
                                                       m_options.dev_url,
            .width = window_size.width,
            .height = window_size.height,
        });

        auto& task_graph = get_task_graph();
        auto& pre_update = task_graph.get_group("PreUpdate");
        auto& update_window = task_graph.get_task("Update Window");

        task_graph.add_task()
            .set_name("Editor PreUpdate")
            .set_group(pre_update)
            .add_dependency(update_window)
            .set_execute(
                [this]()
                {
                    tick_pre_update();
                });

        return true;
    }

    void shutdown() override
    {
        if (m_cef_overlay != nullptr)
        {
            m_cef_overlay->shutdown();
            m_cef_overlay.reset();
        }

        if (m_rpc_server != nullptr)
        {
            m_rpc_server->stop();
            m_rpc_server.reset();
        }
    }

private:
    void register_builtin_rpc_methods()
    {
        m_rpc_server->register_method(
            "editor.undo",
            [this](const violet::dictionary& params) -> violet::dictionary
            {
                (void)params;
                return {{"ok", m_command_history.undo()}};
            });

        m_rpc_server->register_method(
            "editor.redo",
            [this](const violet::dictionary& params) -> violet::dictionary
            {
                (void)params;
                return {{"ok", m_command_history.redo()}};
            });

        m_rpc_server->register_method(
            "viewport.syncRects",
            [this](const violet::dictionary& params) -> violet::dictionary
            {
                if (params.contains("viewports") && params["viewports"].is_array())
                {
                    std::vector<viewport_rect> rects;
                    for (const auto& item : params["viewports"])
                    {
                        viewport_rect rect = {};
                        rect.id = item.value("id", std::string{});
                        rect.x = item.value("x", 0u);
                        rect.y = item.value("y", 0u);
                        rect.width = item.value("width", 0u);
                        rect.height = item.value("height", 0u);
                        rect.visible = item.value("visible", false);
                        rects.push_back(std::move(rect));
                    }
                    m_viewport_manager.sync_rects(rects);
                }
                return {{"ok", true}};
            });
    }

    void tick_pre_update()
    {
        if (m_cef_overlay != nullptr)
        {
            m_cef_overlay->pump_message_loop();
        }

        if (m_rpc_server != nullptr)
        {
            m_rpc_server->pump_main_thread();
        }
    }

    editor_launch_options m_options;
    std::unique_ptr<rpc_server> m_rpc_server;
    std::unique_ptr<cef_overlay_system> m_cef_overlay;
    editor_viewport_manager m_viewport_manager;
    command_history m_command_history;
};
} // namespace

editor_app::editor_app(editor_launch_options options)
    : m_options(std::move(options))
{
}

editor_app::~editor_app() = default;

int editor_app::run()
{
    violet::log::info("[editor] Launching Violet Editor (ws_port={}).", m_options.ws_port);

    violet::application app(m_options.config_path);
    app.install<editor_runtime_system>(m_options);
    app.run();

    return 0;
}
} // namespace violet::editor
