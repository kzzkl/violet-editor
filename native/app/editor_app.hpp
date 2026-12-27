#pragma once

#include <cstdint>
#include <string>

namespace violet::editor
{
struct editor_launch_options
{
    std::string config_path;
    std::string dev_url;
    std::uint16_t ws_port{9420};
};

class editor_app
{
public:
    explicit editor_app(editor_launch_options options);
    ~editor_app();

    int run();

private:
    editor_launch_options m_options;
};
} // namespace violet::editor
