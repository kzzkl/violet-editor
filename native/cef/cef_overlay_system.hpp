#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace violet::editor
{
struct cef_overlay_desc
{
    std::string initial_url;
    std::uint32_t width{1280};
    std::uint32_t height{720};
    float device_scale_factor{1.0f};
};

struct dirty_rect
{
    std::uint32_t x{0};
    std::uint32_t y{0};
    std::uint32_t width{0};
    std::uint32_t height{0};
};

class cef_overlay_system
{
public:
    cef_overlay_system();
    ~cef_overlay_system();

    bool initialize(const cef_overlay_desc& desc);
    void shutdown();

    void resize(std::uint32_t width, std::uint32_t height, float device_scale_factor = 1.0f);
    void pump_message_loop();

    bool is_initialized() const noexcept
    {
        return m_initialized;
    }

    std::uint32_t get_width() const noexcept
    {
        return m_width;
    }

    std::uint32_t get_height() const noexcept
    {
        return m_height;
    }

    const std::vector<dirty_rect>& consume_dirty_rects() noexcept;

private:
    bool m_initialized{false};
    std::uint32_t m_width{0};
    std::uint32_t m_height{0};
    float m_device_scale_factor{1.0f};
    std::vector<dirty_rect> m_pending_dirty_rects;
};
} // namespace violet::editor
