#pragma once

#include <juce_audio_processors/juce_audio_processors.h>
#include "PluginProcessor.h"

class LeFlowLiveEditor : public juce::AudioProcessorEditor, private juce::Timer
{
public:
    explicit LeFlowLiveEditor (LeFlowLiveProcessor&);
    ~LeFlowLiveEditor() override;

    void paint (juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;
    void refresh();
    void saveSettings();

    LeFlowLiveProcessor& processor;
    std::unique_ptr<juce::PropertiesFile> settings;

    juce::TextButton startButton { "Pokreni prenos" };
    juce::TextButton copyButton { "Kopiraj link" };
    juce::TextButton stopButton { "Zaustavi prenos" };
    juce::Label linkLabel, statusLabel, listenersLabel, messageLabel;
    juce::Label serverCaption, keyCaption;
    juce::TextEditor serverEditor, keyEditor;

    int statusLevel = 0;
    juce::Colour statusColour;
    int copiedTicks = 0;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (LeFlowLiveEditor)
};
