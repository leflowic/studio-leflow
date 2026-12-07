#include "PluginProcessor.h"
#include "PluginEditor.h"

LeFlowLiveProcessor::LeFlowLiveProcessor()
    : AudioProcessor (BusesProperties()
                          .withInput ("Input", juce::AudioChannelSet::stereo(), true)
                          .withOutput ("Output", juce::AudioChannelSet::stereo(), true))
{
    juce::PropertiesFile::Options o;
    o.applicationName = "LeFlowLive";
    o.folderName = "Studio LeFlow";
    o.filenameSuffix = ".settings";
    o.osxLibrarySubFolder = "Application Support";
    settings = std::make_unique<juce::PropertiesFile> (o);

    // "server" is not in the UI: studioleflow.com unless overridden for testing
    account.server = settings->getValue ("server", "https://studioleflow.com");
    account.token = SiteApi::unprotect (settings->getValue ("token"));
    account.me.username = settings->getValue ("username");
    account.me.id = settings->getIntValue ("userId");
    settings->removeValue ("key"); // the old shared stream key is gone
}

LeFlowLiveProcessor::~LeFlowLiveProcessor()
{
    streamer.stop();
}

void LeFlowLiveProcessor::saveLogin()
{
    settings->setValue ("token", SiteApi::protect (account.token));
    settings->setValue ("username", account.me.username);
    settings->setValue ("userId", account.me.id);
    settings->saveIfNeeded();
}

void LeFlowLiveProcessor::clearLogin()
{
    streamer.stop();
    account.token.clear();
    account.me = {};
    account.license = {};
    account.licenseKnown = false;
    allowed.clear();
    streamer.setAllowedUsers ({});
    settings->removeValue ("token");
    settings->removeValue ("username");
    settings->removeValue ("userId");
    settings->saveIfNeeded();
}

void LeFlowLiveProcessor::pushAllowedToStreamer()
{
    std::vector<int> ids;
    for (auto& u : allowed)
        ids.push_back (u.id);
    streamer.setAllowedUsers (ids);
}

bool LeFlowLiveProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    // master bus: stereo in, stereo out (mono is accepted and sent as dual mono)
    const auto in = layouts.getMainInputChannelSet();
    const auto out = layouts.getMainOutputChannelSet();
    if (in != out)
        return false;
    return in == juce::AudioChannelSet::stereo() || in == juce::AudioChannelSet::mono();
}

void LeFlowLiveProcessor::prepareToPlay (double sampleRate, int)
{
    streamer.setHostSampleRate (sampleRate);
}

void LeFlowLiveProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer&)
{
    juce::ScopedNoDenormals noDenormals;

    // pass-through: the buffer is not modified at all
    const int n = buffer.getNumSamples();
    if (n <= 0 || buffer.getNumChannels() == 0)
        return;

    const float* left = buffer.getReadPointer (0);
    const float* right = buffer.getNumChannels() > 1 ? buffer.getReadPointer (1) : left;
    streamer.pushAudio (left, right, n); // lock-free, drops if the encoder falls behind
}

juce::AudioProcessorEditor* LeFlowLiveProcessor::createEditor()
{
    return new LeFlowLiveEditor (*this);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new LeFlowLiveProcessor();
}
