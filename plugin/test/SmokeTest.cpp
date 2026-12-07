// Headless end-to-end check of the real streaming code (LiveStreamer.cpp):
//   LeFlowLiveSmokeTest <server> <key> <seconds> [sampleRate]
// Feeds a stereo test tone (440 Hz left, 660 Hz right) through pushAudio()
// in real time, like a DAW's master bus, and prints status and the link.
// Open the link in a browser to listen; the left/right pitch proves the
// stereo image survives. Not shipped in the plugin.
#include <juce_core/juce_core.h>
#include "../src/LiveStreamer.h"
#include <cmath>
#include <iostream>

int main (int argc, char** argv)
{
    if (argc < 4)
    {
        std::cout << "usage: LeFlowLiveSmokeTest <server> <key> <seconds> [sampleRate]\n";
        return 2;
    }
    const double rate = argc > 4 ? std::atof (argv[4]) : 44100.0;
    const int seconds = std::atoi (argv[3]);
    const int block = (int) (rate / 100.0); // 10 ms blocks

    LiveStreamer s;
    s.setHostSampleRate (rate);
    s.start (argv[1], argv[2]);

    std::vector<float> l ((size_t) block), r ((size_t) block);
    double phase = 0.0;
    auto lastState = LiveStreamer::State::Off;
    juce::String lastLink;
    int lastListeners = -1;
    const auto t0 = juce::Time::getMillisecondCounterHiRes();
    for (int i = 0; i < seconds * 100; ++i)
    {
        for (int n = 0; n < block; ++n, phase += 1.0)
        {
            l[(size_t) n] = 0.3f * (float) std::sin (2.0 * juce::MathConstants<double>::pi * 440.0 * phase / rate);
            r[(size_t) n] = 0.3f * (float) std::sin (2.0 * juce::MathConstants<double>::pi * 660.0 * phase / rate);
        }
        s.pushAudio (l.data(), r.data(), block);

        if (s.getState() != lastState || s.getLink() != lastLink || s.getListenerCount() != lastListeners)
        {
            lastState = s.getState();
            lastLink = s.getLink();
            lastListeners = s.getListenerCount();
            std::cout << "state=" << (int) lastState << " listeners=" << lastListeners << " link=" << lastLink
                      << " msg=" << s.getMessage() << std::endl;
        }
        // real-time pacing: block i is due at t0 + 10 ms * i
        const double due = t0 + 10.0 * (i + 1);
        const double now = juce::Time::getMillisecondCounterHiRes();
        if (due > now)
            juce::Thread::sleep ((int) (due - now));
    }
    s.stop();
    std::cout << "stopped" << std::endl;
    return 0;
}
