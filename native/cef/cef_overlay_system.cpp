#include "cef/cef_overlay_system.hpp"
#include "common/log.hpp"

namespace violet::editor
{
cef_overlay_system::cef_overlay_system() = default;

cef_overlay_system::~cef_overlay_system()
{
    shutdown();
}

bool cef_overlay_system::initialize(const cef_overlay_desc& desc)
{
    m_width = desc.width;
    m_height = desc.height;
    m_device_scale_factor = desc.device_scale_factor;

#if defined(VIOLET_EDITOR_ENABLE_CEF)
    violet::log::info(
        "[editor/cef] Initializing CEF OSR ({}x{}, url={}).",
        m_width,
        m_height,
        desc.initial_url);
    // Phase 1: Wire CefInitialize, CefBrowserHost::CreateBrowser with windowless_rendering_enabled,
    // and CefRenderHandler::OnPaint dirty-rect upload.
    m_initialized = true;
    return true;
#else
    violet::log::warn(
        "[editor/cef] Built with VIOLET_EDITOR_ENABLE_CEF=OFF; running without embedded CEF.");
    m_initialized = false;
    return true;
#endif
}

void cef_overlay_system::shutdown()
{
    if (!m_initialized)
    {
        return;
    }

#if defined(VIOLET_EDITOR_ENABLE_CEF)
    // Phase 1: Close browser and call CefShutdown().
#endif

    m_pending_dirty_rects.clear();
    m_initialized = false;
}

void cef_overlay_system::resize(
    std::uint32_t width,
    std::uint32_t height,
    float device_scale_factor)
{
    m_width = width;
    m_height = height;
    m_device_scale_factor = device_scale_factor;
}

void cef_overlay_system::pump_message_loop()
{
#if defined(VIOLET_EDITOR_ENABLE_CEF)
    if (m_initialized)
    {
        // Phase 1: CefDoMessageLoopWork();
    }
#endif
}

const std::vector<dirty_rect>& cef_overlay_system::consume_dirty_rects() noexcept
{
    return m_pending_dirty_rects;
}
} // namespace violet::editor
