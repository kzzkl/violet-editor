#include "render/editor_viewport_manager.hpp"

namespace violet::editor
{
void editor_viewport_manager::sync_rects(const std::vector<viewport_rect>& rects)
{
    m_viewports.clear();
    for (const auto& rect : rects)
    {
        if (!rect.id.empty())
        {
            m_viewports[rect.id] = rect;
        }
    }
}
} // namespace violet::editor
