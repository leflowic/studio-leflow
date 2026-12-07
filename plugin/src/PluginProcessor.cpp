#include "PluginProcessor.h"
#include "PluginEditor.h"

LeFlowLiveProcessor::LeFlowLiveProcessor()
    : AudioProcessor (BusesProperties()
                          .withInput ("Input", juce::AudioChannelSet::stereo(), true)
                          .withOutput ("Output", juce::AudioChannelSet::stereo(), true))
{
}

LeFlowLiveProcessor::~LeFlowLiveProcessor()
{
    streamer.stop();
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
