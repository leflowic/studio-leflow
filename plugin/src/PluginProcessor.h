#pragma once

#include <juce_audio_processors/juce_audio_processors.h>
#include "LiveStreamer.h"
#include "SiteApi.h"

// Flowline: put it last on the master bus. The audio passes through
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

    const juce::String getName() const override { return "Flowline"; }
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
    // never start streaming by itself, and never to last week's client. The
    // login lives in global settings (token encrypted, see SiteApi::protect).
    void getStateInformation (juce::MemoryBlock&) override {}
    void setStateInformation (const void*, int) override {}

    LiveStreamer& getStreamer() { return streamer; }

    // Account + chosen listeners. Message thread only; kept here (not in the
    // editor) so closing the plugin window doesn't lose them mid-session.
    struct Account
    {
        juce::String server, token;
        SiteUser me;
        LicenseInfo license;
        DeviceInfo device;
        bool licenseKnown = false;
    };
    Account& getAccount() { return account; }
    std::vector<SiteUser>& getAllowed() { return allowed; }
    void saveLogin();   // token + username -> settings
    void clearLogin();  // logout: forget the token, stop streaming
    void pushAllowedToStreamer();

    // UI language: English unless the user picked Serbian (asked on first start)
    bool isLanguageChosen() const;
    void saveLanguage (bool english);

    // last invited people, for one-click re-invite (never invited automatically)
    std::vector<SiteUser> getRecent() const;
    void rememberRecent (const SiteUser&);
    void saveBitrate (int bps);
    void saveLossless (bool on);
    void saveTalkback (bool on);
    void saveTalkVolume (float gain);

    // output level (what the clients get), read + reset by the editor
    float takePeak (int channel) noexcept { return peaks[channel & 1].exchange (0.0f); }

private:
    LiveStreamer streamer;
    Account account;
    std::vector<SiteUser> allowed;
    std::unique_ptr<juce::PropertiesFile> settings;
    std::atomic<float> peaks[2] { 0.0f, 0.0f };

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (LeFlowLiveProcessor)
};
