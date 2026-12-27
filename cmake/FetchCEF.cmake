# Downloads the official prebuilt minimal CEF binary distribution from Spotify CDN
# into external/cef/ and configures libcef_dll_wrapper.

if (WIN32)
    set(CEF_PLATFORM "windows64")
elseif (APPLE)
    if (CMAKE_SYSTEM_PROCESSOR MATCHES "arm64|aarch64")
        set(CEF_PLATFORM "macosarm64")
    else()
        set(CEF_PLATFORM "macosx64")
    endif()
elseif (UNIX)
    if (CMAKE_SYSTEM_PROCESSOR MATCHES "arm64|aarch64")
        set(CEF_PLATFORM "linuxarm64")
    else()
        set(CEF_PLATFORM "linux64")
    endif()
else()
    message(FATAL_ERROR "Unsupported platform for CEF prebuilt binaries.")
endif()

set(CEF_ARCHIVE_NAME "cef_binary_${VIOLET_EDITOR_CEF_VERSION}_${CEF_PLATFORM}_minimal")
set(CEF_DOWNLOAD_DIR "${CMAKE_SOURCE_DIR}/external/cef")
set(CEF_ROOT "${CEF_DOWNLOAD_DIR}/${CEF_ARCHIVE_NAME}")
set(CEF_ARCHIVE_PATH "${CEF_DOWNLOAD_DIR}/${CEF_ARCHIVE_NAME}.tar.bz2")

if (NOT EXISTS "${CEF_ROOT}/CMakeLists.txt")
    file(MAKE_DIRECTORY "${CEF_DOWNLOAD_DIR}")

    string(REPLACE "+" "%2B" CEF_ARCHIVE_URL_NAME "${CEF_ARCHIVE_NAME}")
    set(CEF_DOWNLOAD_URL "https://cef-builds.spotifycdn.com/${CEF_ARCHIVE_URL_NAME}.tar.bz2")

    if (NOT EXISTS "${CEF_ARCHIVE_PATH}")
        message(STATUS "[violet-editor] Downloading CEF: ${CEF_DOWNLOAD_URL}")
        file(DOWNLOAD
            "${CEF_DOWNLOAD_URL}"
            "${CEF_ARCHIVE_PATH}"
            SHOW_PROGRESS
            STATUS DOWNLOAD_STATUS)
        list(GET DOWNLOAD_STATUS 0 STATUS_CODE)
        if (NOT STATUS_CODE EQUAL 0)
            file(REMOVE "${CEF_ARCHIVE_PATH}")
            message(FATAL_ERROR "[violet-editor] Failed to download CEF: ${DOWNLOAD_STATUS}")
        endif()
    endif()

    message(STATUS "[violet-editor] Extracting CEF into ${CEF_DOWNLOAD_DIR}")
    execute_process(
        COMMAND ${CMAKE_COMMAND} -E tar xjf "${CEF_ARCHIVE_PATH}"
        WORKING_DIRECTORY "${CEF_DOWNLOAD_DIR}"
        RESULT_VARIABLE EXTRACT_RESULT)
    if (NOT EXTRACT_RESULT EQUAL 0)
        message(FATAL_ERROR "[violet-editor] Failed to extract CEF archive.")
    endif()
endif()

set(CEF_ROOT "${CEF_ROOT}" CACHE PATH "Path to CEF binary distribution" FORCE)
list(APPEND CMAKE_MODULE_PATH "${CEF_ROOT}/cmake")

# Use dynamic CRT (/MD /MDd) on MSVC to match violet-engine.
set(CEF_RUNTIME_LIBRARY_FLAG "/MD" CACHE STRING "" FORCE)
set(USE_SANDBOX OFF CACHE BOOL "" FORCE)

find_package(CEF REQUIRED)
add_subdirectory("${CEF_LIBCEF_DLL_WRAPPER_PATH}" "${CMAKE_BINARY_DIR}/libcef_dll_wrapper")
