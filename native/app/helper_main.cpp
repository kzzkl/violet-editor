#if defined(VIOLET_EDITOR_ENABLE_CEF)
#include "include/cef_app.h"
#endif

int main(int argc, char** argv)
{
#if defined(VIOLET_EDITOR_ENABLE_CEF)
#if defined(_WIN32)
    CefMainArgs main_args(GetModuleHandle(nullptr));
#else
    CefMainArgs main_args(argc, argv);
#endif
    return CefExecuteProcess(main_args, nullptr, nullptr);
#else
    (void)argc;
    (void)argv;
    return 0;
#endif
}
