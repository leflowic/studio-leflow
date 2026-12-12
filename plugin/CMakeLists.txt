cmake_minimum_required(VERSION 3.25)

# Static MSVC runtime to match the x64-windows-static vcpkg triplet, so the
# .vst3 has no runtime DLL dependencies on the studio machine.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

# The one version number: the plugin (VST3 + exe file info, FLOWLINE_VERSION sent to
# the site) and the installer (build.ps1 passes it to Inno Setup) all read it from here.
project(LeFlowLive VERSION 0.8.0 LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(FetchContent)
FetchContent_Declare(
  juce
  GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
  GIT_TAG 8.0.15
  GIT_SHALLOW TRUE
)
FetchContent_MakeAvailable(juce)

# from vcpkg (see vcpkg.json): WebRTC transport + Opus encoder
find_package(LibDataChannel CONFIG REQUIRED)
find_package(Opus CONFIG REQUIRED)

juce_add_plugin(LeFlowLive
  COMPANY_NAME "Studio LeFlow"
  COMPANY_WEBSITE "https://studioleflow.com"
  COMPANY_EMAIL "podrska@studioleflow.com"
  COMPANY_COPYRIGHT "Copyright (c) 2026 Studio LeFlow"
  VERSION ${PROJECT_VERSION}
  DESCRIPTION "Flowline - live mix streaming to your clients"
  ICON_BIG installer/icon-1024.png
  PLUGIN_MANUFACTURER_CODE Lflw
  PLUGIN_CODE LfLv
  FORMATS VST3 Standalone
  PRODUCT_NAME "Flowline"
  BUNDLE_ID com.studioleflow.flowline
  IS_SYNTH FALSE
  NEEDS_MIDI_INPUT FALSE
  NEEDS_MIDI_OUTPUT FALSE
  IS_MIDI_EFFECT FALSE
  VST3_CATEGORIES Fx Tools
  COPY_PLUGIN_AFTER_BUILD FALSE
)

target_sources(LeFlowLive PRIVATE
  src/PluginProcessor.cpp
  src/PluginEditor.cpp
  src/LiveStreamer.cpp
  src/SiteApi.cpp
  src/FlowlineLookAndFeel.cpp
)

target_compile_definitions(LeFlowLive PUBLIC
  JUCE_WEB_BROWSER=0
  JUCE_USE_CURL=0
  JUCE_VST3_CAN_REPLACE_VST2=0
  JUCE_STANDALONE_FILTER_WINDOW_USE_KIOSK_MODE=0
  "FLOWLINE_VERSION=\"${PROJECT_VERSION}\""
)

# Fonts (the site's: Clash Display, Satoshi, Geist Mono) and the logo
juce_add_binary_data(FlowlineAssets SOURCES
  fonts/ClashDisplay-Semibold.ttf
  fonts/Satoshi-Regular.ttf
  fonts/Satoshi-Medium.ttf
  fonts/Satoshi-Bold.ttf
  fonts/GeistMono-Regular.ttf
  assets/logo-white.png
  assets/lux/grain.png
  assets/lux/satin.png
  assets/lux/knob.png
  assets/lux/thumb.png
  assets/lux/avatar.png
  assets/lux/icon-copy.svg
  assets/lux/icon-stop.svg
  assets/lux/icon-play.svg
  assets/lux/icon-send.svg
  assets/lux/icon-chevron-down.svg
  assets/lux/icon-comment.svg
  assets/lux/icon-search.svg)

target_link_libraries(LeFlowLive
  PRIVATE
    FlowlineAssets
    juce::juce_audio_utils
    juce::juce_cryptography
    LibDataChannel::LibDataChannel
    Opus::opus
  PUBLIC
    juce::juce_recommended_config_flags
    juce::juce_recommended_lto_flags
    juce::juce_recommended_warning_flags
)

# Headless end-to-end test of the streaming code (not shipped):
#   LeFlowLiveSmokeTest http://localhost:5299 <key> 30
option(LEFLOW_LIVE_SMOKE_TEST "Build the headless streaming smoke test" ON)
if(LEFLOW_LIVE_SMOKE_TEST)
  juce_add_console_app(LeFlowLiveSmokeTest PRODUCT_NAME "LeFlowLiveSmokeTest")
  target_sources(LeFlowLiveSmokeTest PRIVATE test/SmokeTest.cpp src/LiveStreamer.cpp src/SiteApi.cpp)
  target_compile_definitions(LeFlowLiveSmokeTest PRIVATE JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 "FLOWLINE_VERSION=\"${PROJECT_VERSION}\"")
  target_link_libraries(LeFlowLiveSmokeTest PRIVATE
    juce::juce_core juce::juce_audio_basics juce::juce_cryptography
    LibDataChannel::LibDataChannel Opus::opus
    juce::juce_recommended_config_flags)
endif()

# Source files are UTF-8 (Serbian UI text); make MSVC read them that way.
foreach(t LeFlowLive LeFlowLiveSmokeTest)
  if(TARGET ${t} AND MSVC)
    target_compile_options(${t} PRIVATE /utf-8)
  endif()
endforeach()
