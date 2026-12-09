#pragma once

#include <juce_core/juce_core.h>
#include <juce_audio_basics/juce_audio_basics.h>
#include <atomic>
#include <vector>
#include <memory>

// Streams a stereo signal to listeners of studioleflow.com/flowline/<id>.
//
//   audio thread  -> pushAudio(): copy into a lock-free FIFO, nothing else
//   encoder thread -> resample to 48 kHz, Opus-encode 10 ms stereo frames,
//                     hand each packet to every connected listener
//   network threads (libdatachannel) -> signaling WebSocket to the site,
//                     one WebRTC peer connection per listener
//
// Lossless (0.5): every peer connection also carries a data channel "pcm".
// When lossless is on and the listener's page asks for it, the encoder
// thread sends 10 ms chunks of 24-bit PCM at the project's sample rate over
// it (no resampling, no codec). Opus keeps flowing next to it, so the page
// can fall back without a gap if the connection can't keep up.
//
// Talkback (0.7): every peer connection also carries a data channel "talk"
// (unordered, no retransmits). While a listener holds the talk button on the
// page, it sends 20 ms of 16 kHz mono voice per packet. One person has the
// floor at a time; the voice goes into a lock-free ring and mixTalkback() adds
// it to the plugin's output on the audio thread, AFTER pushAudio(), so the
// listeners never get it back in the stream. Skipped during offline renders.
//
// If the internet drops, only the network side notices: the FIFO keeps being
// drained (packets are dropped), the WebSocket reconnects every few seconds
// and resumes the same session id, so the client's link keeps working.
struct Net; // network side, LiveStreamer.cpp

class LiveStreamer
{
public:
    enum class State { Off, Connecting, Live, Reconnecting, Error };

    LiveStreamer();
    ~LiveStreamer();

    // audio side
    void setHostSampleRate (double sampleRate);
    void pushAudio (const float* left, const float* right, int numSamples) noexcept;

    // control (message thread)
    void start (const juce::String& serverUrl, const juce::String& loginToken);
    void stop();
    // site users allowed to listen; sent now if live, and again on every (re)connect
    void setAllowedUsers (const std::vector<int>& userIds);
    // 128000..320000; applied by the encoder within one frame
    void setBitrate (int bitsPerSecond);
    int getBitrate() const noexcept { return bitrate.load(); }
    // full quality next to Opus: 24-bit PCM at the host rate, for listeners who ask for it
    void setLossless (bool on);
    bool isLossless() const noexcept { return lossless.load(); }
    int getLosslessListenerCount() const noexcept { return losslessListeners.load(); }
    // listeners hear silence (the studio keeps hearing everything); they see "utišano"
    void setMutedForListeners (bool on);
    bool isMutedForListeners() const noexcept { return mutedForListeners.load(); }
    // talkback: listeners can hold a button and talk to the studio
    void setTalkback (bool on);
    bool isTalkback() const noexcept { return talkback.load(); }
    void setTalkbackGain (float g) noexcept { talkGain.store (g); }
    float getTalkbackGain() const noexcept { return talkGain.load(); }
    // audio thread: adds the talking listener's voice to the output (call after pushAudio)
    void mixTalkback (float* left, float* right, int numSamples) noexcept;
    juce::String getTalker() const; // "" = nobody is talking
    int getTalkPackets() const noexcept { return talkPackets.load(); }

    // a short message shown on listeners' screens ("" removes it)
    void setNote (const juce::String& text);
    juce::String getNote() const;

    struct Comment { juce::String name, text; juce::int64 at = 0; };
    std::vector<Comment> getComments() const; // newest first
    int getCommentCount() const noexcept { return commentCount.load(); }
    juce::int64 getLiveSinceMs() const noexcept { return liveSince.load(); } // 0 = not live yet

    // status (any thread)
    State getState() const noexcept { return state.load(); }
    int getListenerCount() const noexcept { return listeners.load(); }
    bool isActive() const noexcept { return active.load(); }
    juce::String getLink() const;
    juce::String getMessage() const;
    juce::StringArray getListenerNames() const;
    // who has the link open: per invited user ("opened" / "listening" / "left", since when, local ms),
    // and signed-in people not on the list who opened it (newest first)
    struct Presence { int id = 0; juce::String state; juce::int64 since = 0; };
    struct Knock { int id = 0; juce::String username; juce::int64 at = 0; };
    std::vector<Presence> getPresence() const;
    std::vector<Knock> getKnocks() const;
    juce::String getErrorCode() const; // "login" = token expired, "license" = no / expired licence

    struct Impl; // WebRTC + Opus internals, LiveStreamer.cpp

private:
    friend struct Impl;
    friend struct Net;
    void setStatus (State s, const juce::String& message);
    void setLink (const juce::String& link);
    std::vector<int> getAllowedUsers() const;

    std::atomic<State> state { State::Off };
    std::atomic<int> listeners { 0 };
    std::atomic<bool> active { false };
    std::atomic<double> hostSampleRate { 48000.0 };
    std::atomic<int> bitrate { 256000 };
    std::atomic<bool> mutedForListeners { false };
    std::atomic<bool> lossless { false };
    std::atomic<int> losslessListeners { 0 };
    std::atomic<int> commentCount { 0 };
    std::atomic<juce::int64> liveSince { 0 };

    // talkback: network threads write (one at a time, under Net's mutex), the audio thread reads
    static constexpr uint32_t kTalkRing = 1u << 15; // ~2 s at 16 kHz
    static constexpr double kTalkRate = 16000.0;
    std::atomic<bool> talkback { true };
    std::atomic<bool> talkActive { false }; // someone has the floor
    std::atomic<float> talkGain { 0.8f };
    std::atomic<int> talkPackets { 0 };
    std::vector<float> talkRing = std::vector<float> (kTalkRing);
    std::atomic<uint32_t> talkWrite { 0 }, talkRead { 0 };
    void writeTalk (const int16_t* samples, int n) noexcept;
    // audio thread only
    double talkFrac = 0.0;
    float talkPrev = 0.0f, talkNext = 0.0f, talkEnv = 0.0f;
    bool talkPlaying = false;
    juce::String talker; // textLock

    juce::AbstractFifo fifo { 96000 }; // ~1 s at 96 kHz, 2 s at 48 kHz
    juce::AudioBuffer<float> fifoBuffer { 2, 96000 };

    mutable juce::CriticalSection textLock;
    juce::String link, message, errorCode;
    juce::StringArray listenerNames;
    std::vector<Presence> presence;
    std::vector<Knock> knocks;
    std::vector<int> allowedUsers;
    juce::String note;
    std::vector<Comment> comments;
    juce::String liveSessionId;

    std::unique_ptr<Impl> impl;

    JUCE_DECLARE_NON_COPYABLE (LiveStreamer)
};
