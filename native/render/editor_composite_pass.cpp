#include "render/editor_composite_pass.hpp"

namespace violet::editor
{
void editor_composite_pass::add(violet::render_graph& graph, const parameter& parameter)
{
    (void)graph;
    (void)parameter;
    // Phase 1:
    // 1. Blit all visible offscreen viewport rhi_textures into their Dockview rectangles on
    //    swapchain_target.
    // 2. Draw fullscreen triangle sampling cef_ui_texture with premultiplied alpha blending.
}
} // namespace violet::editor
