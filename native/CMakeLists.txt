if (MSVC)
    add_compile_options(/W3 /WX)
else()
    add_compile_options(-Wall -Wextra -pedantic -Werror)
endif()

add_executable(violet-editor
    app/main.cpp
    app/editor_app.cpp
    cef/cef_overlay_system.cpp
    render/editor_viewport_manager.cpp
    render/editor_composite_pass.cpp
    bridge/schema_registry.cpp
    bridge/rpc_server.cpp
    commands/command_history.cpp)

target_include_directories(violet-editor
    PRIVATE
        ${CMAKE_CURRENT_SOURCE_DIR})

target_link_libraries(violet-editor
    PRIVATE
        violet::graphics
        violet::window
        violet::scene)

if (VIOLET_EDITOR_ENABLE_CEF)
    target_compile_definitions(violet-editor PRIVATE VIOLET_EDITOR_ENABLE_CEF=1)
    target_include_directories(violet-editor PRIVATE "${CEF_ROOT}")
    target_link_libraries(violet-editor
        PRIVATE
            libcef_lib
            libcef_dll_wrapper
            ${CEF_STANDARD_LIBS})

    add_executable(violet-editor-helper
        app/helper_main.cpp)
    target_include_directories(violet-editor-helper PRIVATE "${CEF_ROOT}")
    target_link_libraries(violet-editor-helper
        PRIVATE
            libcef_lib
            libcef_dll_wrapper
            ${CEF_STANDARD_LIBS})

    install(TARGETS violet-editor-helper
        RUNTIME DESTINATION bin)
endif()

if (VIOLET_EDITOR_ENABLE_WS)
    target_compile_definitions(violet-editor PRIVATE VIOLET_EDITOR_ENABLE_WS=1)
    target_link_libraries(violet-editor PRIVATE ixwebsocket)
endif()

install(TARGETS violet-editor
    RUNTIME DESTINATION bin
    LIBRARY DESTINATION lib
    ARCHIVE DESTINATION lib)

install(DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/render/shaders/"
    DESTINATION bin/assets/shaders/editor)
