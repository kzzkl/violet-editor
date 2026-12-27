#pragma once

#include <cstdint>
#include <string>
#include <unordered_map>
#include <vector>

namespace violet::editor
{
struct viewport_rect
{
    std::string id;
    std::uint32_t x{0};
    std::uint32_t y{0};
    std::uint32_t width{0};
    std::uint32_t height{0};
    bool visible{false};
};

class editor_viewport_manager
{
public:
    void sync_rects(const std::vector<viewport_rect>& rects);

    const std::unordered_map<std::string, viewport_rect>& get_viewports() const noexcept
    {
        return m_viewports;
    }

private:
    std::unordered_map<std::string, viewport_rect> m_viewports;
};
} // namespace violet::editor
