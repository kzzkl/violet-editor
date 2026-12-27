cmake_minimum_required(VERSION 3.25 FATAL_ERROR)

if (NOT CMAKE_CXX_STANDARD)
    set(CMAKE_CXX_STANDARD 20)
    set(CMAKE_CXX_STANDARD_REQUIRED ON)
endif()

set_property(GLOBAL PROPERTY USE_FOLDERS ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

project(violet-editor LANGUAGES C CXX)

list(APPEND CMAKE_MODULE_PATH "${CMAKE_CURRENT_SOURCE_DIR}/cmake")

option(VIOLET_EDITOR_ENABLE_CEF "Download prebuilt CEF binary distribution and enable OSR UI" OFF)
option(VIOLET_EDITOR_ENABLE_WS "Fetch IXWebSocket and enable WebSocket JSON-RPC server" OFF)
set(VIOLET_EDITOR_CEF_VERSION
    "131.3.5+g573f9d9+chromium-131.0.6778.205"
    CACHE STRING "Prebuilt CEF version from Spotify CDN")

if (WIN32)
    add_compile_definitions(UNICODE _UNICODE NOMINMAX)
endif()

# Configure violet-engine submodule without building its samples/tests/legacy editor.
set(VIOLET_BUILD_THIRDPARTY ON CACHE BOOL "" FORCE)
set(VIOLET_BUILD_ENGINE ON CACHE BOOL "" FORCE)
set(VIOLET_BUILD_TESTING OFF CACHE BOOL "" FORCE)
set(VIOLET_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(VIOLET_BUILD_EDITOR OFF CACHE BOOL "" FORCE)

add_subdirectory(external/violet-engine)

if (VIOLET_EDITOR_ENABLE_CEF)
    include(FetchCEF)
endif()

if (VIOLET_EDITOR_ENABLE_WS)
    include(FetchContent)
    set(USE_TLS OFF CACHE BOOL "" FORCE)
    set(USE_ZLIB OFF CACHE BOOL "" FORCE)
    FetchContent_Declare(
        ixwebsocket
        GIT_REPOSITORY https://github.com/machinezone/IXWebSocket.git
        GIT_TAG v11.4.5
        GIT_SHALLOW TRUE
    )
    FetchContent_MakeAvailable(ixwebsocket)
endif()

add_subdirectory(native)
