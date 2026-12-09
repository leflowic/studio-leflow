#include "PluginProcessor.h"
#include "I18n.h"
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
    streamer.setBitrate (settings->getIntValue ("bitrate", 256000));
    streamer.setLossless (settings->getBoolValue ("lossless", false));
    streamer.setTalkback (settings->getBoolValue ("talkback", true));
    streamer.setTalkbackGain ((float) settings->getDoubleValue ("talkVolume", 0.8));
    i18n::setEnglish (settings->getValue ("lang", "en") != "sr");
}

bool LeFlowLiveProcessor::isLanguageChosen() const
{
    return settings->containsKey ("lang");
}

void LeFlowLiveProcessor::saveLanguage (bool english)
{
    i18n::setEnglish (english);
    settings->setValue ("lang", english ? "en" : "sr");
    settings->saveIfNeeded();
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
    settings->removeValue ("recent"); // another person may sign in on this computer
    settings->saveIfNeeded();
}

std::vector<SiteUser> LeFlowLiveProcessor::getRecent() const
{
    std::vector<SiteUser> out;
    auto list = juce::JSON::parse (settings->getValue ("recent"));
    if (auto* arr = list.getArray())
        for (auto& u : *arr)
            if ((int) u["id"] > 0)
                out.push_back ({ (int) u["id"], u["username"].toString() });
    return out;
}

void LeFlowLiveProcessor::rememberRecent (const SiteUser& user)
{
    auto list = getRecent();
    list.erase (std::remove_if (list.begin(), list.end(), [&] (const SiteUser& u) { return u.id == user.id; }), list.end());
    list.insert (list.begin(), user);
    if (list.size() > 6)
        list.resize (6);
    juce::Array<juce::var> arr;
    for (auto& u : list)
    {
        auto* o = new juce::DynamicObject();
        o->setProperty ("id", u.id);
        o->setProperty ("username", u.username);
        arr.add (juce::var (o));
    }
    settings->setValue ("recent", juce::JSON::toString (juce::var (arr), true));
    settings->saveIfNeeded();
}

void LeFlowLiveProcessor::saveLossless (bool on)
{
    streamer.setLossless (on);
    settings->setValue ("lossless", on);
    settings->saveIfNeeded();
}

void LeFlowLiveProcessor::saveTalkback (bool on)
{
    streamer.setTalkback (on);
    settings->setValue ("talkback", on);
    settings->saveIfNeeded();
}

void LeFlowLiveProcessor::saveTalkVolume (float gain)
{
    streamer.setTalkbackGain (gain);
    settings->setValue ("talkVolume", (double) gain);
    settings->saveIfNeeded();
}

void LeFlowLiveProcessor::saveBitrate (int bps)
{
    streamer.setBitrate (bps);
    settings->setValue ("bitrate", bps);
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

    // K-weighting for the loudness readout (BS.1770: high shelf + RLB high-pass, any sample rate)
    const double pi = juce::MathConstants<double>::pi;
    double f0 = 1681.974450955533, gain = 3.999843853973347, q = 0.7071752369554196;
    double k = std::tan (pi * f0 / sampleRate);
    const double vh = std::pow (10.0, gain / 20.0), vb = std::pow (vh, 0.4996667741545416);
    double a0 = 1.0 + k / q + k * k;
    Biquad shelf;
    shelf.b0 = (vh + vb * k / q + k * k) / a0;
    shelf.b1 = 2.0 * (k * k - vh) / a0;
    shelf.b2 = (vh - vb * k / q + k * k) / a0;
    shelf.a1 = 2.0 * (k * k - 1.0) / a0;
    shelf.a2 = (1.0 - k / q + k * k) / a0;
    f0 = 38.13547087602444;
    q = 0.5003270373238773;
    k = std::tan (pi * f0 / sampleRate);
    a0 = 1.0 + k / q + k * k;
    Biquad high;
    high.b0 = 1.0;
    high.b1 = -2.0;
    high.b2 = 1.0;
    high.a1 = 2.0 * (k * k - 1.0) / a0;
    high.a2 = (1.0 - k / q + k * k) / a0;
    for (int ch = 0; ch < 2; ++ch)
    {
        kShelf[ch] = shelf;
        kHigh[ch] = high;
    }
}

int LeFlowLiveProcessor::getUiWidth() const
{
    return settings->getIntValue ("uiWidth", 0);
}

void LeFlowLiveProcessor::saveUiWidth (int width)
{
    settings->setValue ("uiWidth", width); // the settings file saves itself a moment later
}

void LeFlowLiveProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer&)
{
    juce::ScopedNoDenormals noDenormals;

    // pass-through: the signal itself is never changed. The only addition is
    // talkback (a listener's voice), mixed in AFTER the stream tap below so it
    // never goes back to the listeners, and never during an offline render.
    const int n = buffer.getNumSamples();
    if (n <= 0 || buffer.getNumChannels() == 0)
        return;

    const float* left = buffer.getReadPointer (0);
    const float* right = buffer.getNumChannels() > 1 ? buffer.getReadPointer (1) : left;

    // meter: block peak, kept until the editor reads it (relaxed is fine for a display)
    const auto rl = juce::FloatVectorOperations::findMinAndMax (left, n);
    const auto rr = juce::FloatVectorOperations::findMinAndMax (right, n);
    const float pl = juce::jmax (rl.getEnd(), -rl.getStart());
    const float pr = juce::jmax (rr.getEnd(), -rr.getStart());
    if (pl > peaks[0].load (std::memory_order_relaxed)) peaks[0].store (pl, std::memory_order_relaxed);
    if (pr > peaks[1].load (std::memory_order_relaxed)) peaks[1].store (pr, std::memory_order_relaxed);

    // loudness: K-weighted energy of what the listeners get (mono counts once, as BS.1770 says)
    {
        const int chans = buffer.getNumChannels() > 1 ? 2 : 1;
        double e = 0.0;
        for (int ch = 0; ch < chans; ++ch)
        {
            const float* d = ch == 0 ? left : right;
            auto& shelf = kShelf[ch];
            auto& high = kHigh[ch];
            for (int i = 0; i < n; ++i)
            {
                const double y = high.process (shelf.process ((double) d[i]));
                e += y * y;
            }
        }
        double cur = kEnergy.load (std::memory_order_relaxed);
        while (! kEnergy.compare_exchange_weak (cur, cur + e, std::memory_order_relaxed)) {}
        kSamples.fetch_add (n, std::memory_order_relaxed);
    }

    streamer.pushAudio (left, right, n); // lock-free, drops if the encoder falls behind

    if (! isNonRealtime())
        streamer.mixTalkback (buffer.getWritePointer (0), buffer.getNumChannels() > 1 ? buffer.getWritePointer (1) : nullptr, n);
}

juce::AudioProcessorEditor* LeFlowLiveProcessor::createEditor()
{
    return new LeFlowLiveEditor (*this);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new LeFlowLiveProcessor();
}
