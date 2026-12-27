#pragma once

#include "graphics/render_graph/render_graph.hpp"

namespace violet::editor
{
class editor_composite_pass
{
public:
    struct parameter
    {
        violet::rdg_texture* swapchain_target{nullptr};
        violet::rdg_texture* cef_ui_texture{nullptr};
    };

    void add(violet::render_graph& graph, const parameter& parameter);
};
} // namespace violet::editor
