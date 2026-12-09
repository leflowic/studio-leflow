#include <cstdlib>
// Headless end-to-end check of the real plugin code (SiteApi + LiveStreamer), no DAW:
//   LeFlowLiveSmokeTest <server> <username> <password> <seconds> [listener] [removeAfterSec]
// Signs in like the plugin, prints the licence, invites <listener> (searched by
// name), then feeds a stereo test tone (440 Hz left, 660 Hz right) at 44.1 kHz in
// real time like a master bus. Optionally takes the listener off the list after
// removeAfterSec. Not shipped in the plugin.
#include <juce_core/juce_core.h>
#include "../src/LiveStreamer.h"
#include "../src/SiteApi.h"
#include <cmath>
#include <iostream>

int main (int argc, char** argv)
{
    if (argc < 5)
    {
        std::cout << "usage: LeFlowLiveSmokeTest <server> <username> <password> <seconds> [listener] [removeAfterSec]\n";
        return 2;
    }
    const juce::String server = argv[1];
    const int seconds = std::atoi (argv[4]);
    const juce::String listener = argc > 5 ? argv[5] : "";
    const int removeAfter = argc > 6 ? std::atoi (argv[6]) : -1;
    const double rate = 44100.0;
    const int block = 441; // 10 ms

    auto login = SiteApi::login (server, argv[2], argv[3]);
    std::cout << "login status=" << login.status << (login.ok() ? "" : " error=" + login.errorText()) << std::endl;
    if (! login.ok())
        return 1;
    const auto token = login.json["token"].toString();
    auto me = SiteApi::me (server, token);
    std::cout << "me=" << me.json["username"].toString() << " | " << SiteApi::describeLicense (SiteApi::parseLicense (me.json)) << std::endl;

    // token round trip through the Windows-protected store
    const auto stored = SiteApi::protect (token);
    std::cout << "dpapi ok=" << (SiteApi::unprotect (stored) == token ? "yes" : "NO") << " stored-prefix=" << stored.substring (0, 6) << std::endl;

    std::vector<int> allowed;
    if (listener.isNotEmpty())
    {
        auto found = SiteApi::searchUsers (server, token, listener.substring (0, 3));
        if (auto* list = found.json.getArray())
            for (auto& u : *list)
                if (u["username"].toString() == listener)
                    allowed.push_back ((int) u["id"]);
        std::cout << "search '" << listener.substring (0, 3) << "' -> " << juce::JSON::toString (found.json, true) << std::endl;
    }

    LiveStreamer s;
    s.setHostSampleRate (rate);
    s.setAllowedUsers (allowed);
    if (std::getenv ("FLOWLINE_LOSSLESS") != nullptr)
        s.setLossless (true); // listeners who ask get 24-bit PCM next to Opus
    s.start (server, token);

    std::vector<float> l ((size_t) block), r ((size_t) block);
    double phase = 0.0;
    juce::String last;
    float talkPeak = 0.0f;
    const auto t0 = juce::Time::getMillisecondCounterHiRes();
    for (int i = 0; i < seconds * 100; ++i)
    {
        for (int n = 0; n < block; ++n, phase += 1.0)
        {
            l[(size_t) n] = 0.3f * (float) std::sin (2.0 * juce::MathConstants<double>::pi * 440.0 * phase / rate);
            r[(size_t) n] = 0.3f * (float) std::sin (2.0 * juce::MathConstants<double>::pi * 660.0 * phase / rate);
        }
        s.pushAudio (l.data(), r.data(), block);
        // talkback: what a listener says is added after the stream tap; measure it on silence
        std::fill (l.begin(), l.end(), 0.0f);
        std::fill (r.begin(), r.end(), 0.0f);
        s.mixTalkback (l.data(), r.data(), block);
        for (float v : l)
            talkPeak = std::max (talkPeak, std::abs (v));

        if (removeAfter >= 0 && i == removeAfter * 100)
        {
            s.setAllowedUsers ({});
            std::cout << "removed all listeners from the list" << std::endl;
        }

        const juce::String now0 = "state=" + juce::String ((int) s.getState()) + " listeners=" + juce::String (s.getListenerCount()) + " lossless=" + juce::String (s.getLosslessListenerCount())
                               + " names=[" + s.getListenerNames().joinIntoString (",") + "] link=" + s.getLink()
                               + " msg=" + s.getMessage() + " code=" + s.getErrorCode()
                               + " talker=" + s.getTalker() + " talkPackets=" + juce::String (s.getTalkPackets() / 25 * 25)
                               + " talkPeak=" + juce::String (talkPeak, 2);
        juce::String presence;
        for (auto& pr : s.getPresence())
            presence << pr.id << ":" << pr.state << " ";
        juce::String knocks;
        for (auto& k : s.getKnocks())
            knocks << k.username << " ";
        const juce::String now = now0 + " presence=[" + presence.trim() + "] knocks=[" + knocks.trim() + "]";
        talkPeak = 0.0f;
        if (now != last)
        {
            last = now;
            std::cout << now << std::endl;
        }
        const double due = t0 + 10.0 * (i + 1);
        const double cur = juce::Time::getMillisecondCounterHiRes();
        if (due > cur)
            juce::Thread::sleep ((int) (due - cur));
    }
    s.stop();
    std::cout << "stopped" << std::endl;
    return 0;
}
