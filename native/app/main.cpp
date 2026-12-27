#include "app/editor_app.hpp"
#include <cstdint>
#include <string>
#include <string_view>

namespace
{
violet::editor::editor_launch_options parse_args(int argc, char** argv)
{
    violet::editor::editor_launch_options options = {};

    for (int i = 1; i < argc; ++i)
    {
        std::string_view arg = argv[i];

        if (arg.starts_with("--dev-url="))
        {
            options.dev_url = std::string(arg.substr(10));
        }
        else if (arg.starts_with("--ws-port="))
        {
            options.ws_port = static_cast<std::uint16_t>(std::stoi(std::string(arg.substr(10))));
        }
        else if (arg.starts_with("--config="))
        {
            options.config_path = std::string(arg.substr(9));
        }
    }

    return options;
}
} // namespace

int main(int argc, char** argv)
{
    violet::editor::editor_launch_options options = parse_args(argc, argv);

    violet::editor::editor_app app(options);
    return app.run();
}
