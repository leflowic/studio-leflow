#pragma once

#include <juce_audio_processors/juce_audio_processors.h>
#include "LiveStreamer.h"

// LeFlow Live: put it last on the master bus. The audio passes through
// untouched (the studio always hears exactly what it heard before); a copy
// goes to LiveStreamer, which encodes and sends it on its own threads. The
// audio thread only does a lock-free copy, so a slow or dead network can
// never cause a dropout in the DAW.
class LeFlowLiveProcessor : public juce::AudioProcessor
{
public:
    LeFlowLiveProcessor();
    ~LeFlowLiveProcessor() override;

    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override {}
    bool isBusesLayoutSupported (const BusesLayout& layouts) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
    using AudioProcessor::processBlock;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "LeFlow Live"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    bool isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override { return 0.0; }

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}

    // Nothing per-project is saved on purpose: a project reopened later must
    // never start streaming by itself. Server/key live in global settings.
    void getStateInformation (juce::MemoryBlock&) override {}
    void setStateInformation (const void*, int) override {}

    LiveStreamer& getStreamer() { return streamer; }

private:
    LiveStreamer streamer;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (LeFlowLiveProcessor)
};
