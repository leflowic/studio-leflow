#include "LiveStreamer.h"
#include "I18n.h"
#include "Device.h"

#include <rtc/rtc.hpp>
#include <opus.h>

#include <map>
#include <mutex>
#include <random>

#if JUCE_WINDOWS
 #include <windows.h>
 #include <wincrypt.h>
 #pragma comment(lib, "crypt32.lib")
#endif

namespace
{
    constexpr int kOpusRate = 48000;
    constexpr int kFrameSamples = 480; // 10 ms: lowest latency that still sounds right

    constexpr int kPayloadType = 111;
    const char* kOpusProfile = "minptime=10;maxaveragebitrate=320000;stereo=1;sprop-stereo=1;useinbandfec=1";

    std::string toWsUrl (const juce::String& server)
    {
        auto s = server.trim();
        if (s.isEmpty())
            s = "https://studioleflow.com";
        while (s.endsWith ("/"))
            s = s.dropLastCharacters (1);
        if (s.startsWithIgnoreCase ("https://"))
            s = "wss://" + s.substring (8);
        else if (s.startsWithIgnoreCase ("http://"))
            s = "ws://" + s.substring (7);
        else if (! s.startsWithIgnoreCase ("ws"))
            s = "wss://" + s;
        return (s + "/api/live").toStdString();
    }

    // OpenSSL on Windows has no system CA store of its own, so certificate
    // checks against the site would fail. Export Windows' trusted roots to a
    // PEM file once and hand it to the TLS layer - verification stays on.
    std::string exportSystemRoots()
    {
       #if JUCE_WINDOWS
        static std::string path = []
        {
            HCERTSTORE store = CertOpenSystemStoreW (0, L"ROOT");
            if (store == nullptr)
                return std::string();
            juce::String pem;
            for (PCCERT_CONTEXT c = CertEnumCertificatesInStore (store, nullptr); c != nullptr;
                 c = CertEnumCertificatesInStore (store, c))
            {
                auto b64 = juce::Base64::toBase64 (c->pbCertEncoded, (size_t) c->cbCertEncoded);
                pem << "-----BEGIN CERTIFICATE-----\n";
                for (int i = 0; i < b64.length(); i += 64)
                    pem << b64.substring (i, i + 64) << "\n";
                pem << "-----END CERTIFICATE-----\n";
            }
            CertCloseStore (store, 0);
            auto file = juce::File::getSpecialLocation (juce::File::tempDirectory).getChildFile ("flowline-roots.pem");
            return file.replaceWithText (pem) ? file.getFullPathName().toStdString() : std::string();
        }();
        return path;
       #else
        return {};
       #endif
    }

    uint32_t randomSsrc()
    {
        static std::mt19937 rng { std::random_device {}() };
        return std::uniform_int_distribution<uint32_t> (1, 0x7fffffff) (rng);
    }
}

//==============================================================================
// Network side. Lives in a shared_ptr so libdatachannel callbacks (which run
// on its own threads and may fire late) can hold a weak reference and check
// `closed` under the mutex before touching anything.
struct Net : std::enable_shared_from_this<Net>
{
    struct Peer
    {
        std::shared_ptr<rtc::PeerConnection> pc;
        std::shared_ptr<rtc::Track> track;
        std::shared_ptr<rtc::DataChannel> pcm; // lossless side channel
        bool wantsPcm = false;                 // the page asked for it
        std::shared_ptr<rtc::DataChannel> talk; // talkback from the listener (0.7)
        std::string name;                       // site username, shown as "talking"
    };

    // talkback floor: who is talking and when their last packet came
    std::string talkerId;
    juce::int64 talkerLastMs = 0;
    static constexpr int kTalkHoldMs = 400; // no packet this long = they let go

    // past this much unsent data the listener's connection can't keep up
    static constexpr size_t kPcmBacklogLimit = 1500 * 1024;

    LiveStreamer& owner;
    std::string url, token;

    std::recursive_mutex m; // recursive: libdatachannel may call back on the same thread
    bool closed = false;
    bool fatal = false; // login expired / no licence: don't keep retrying
    std::shared_ptr<rtc::WebSocket> ws;
    std::map<std::string, Peer> peers;
    std::string sessionId;
    std::vector<rtc::IceServer> iceServers;
    juce::int64 reconnectAt = 0;

    Net (LiveStreamer& o, std::string u, std::string t) : owner (o), url (std::move (u)), token (std::move (t)) {}

    void connect()
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        if (closed)
            return;

        rtc::WebSocket::Configuration cfg;
        if (auto roots = exportSystemRoots(); ! roots.empty())
            cfg.caCertificatePemFile = roots;
        cfg.connectionTimeout = std::chrono::milliseconds (8000);
        cfg.pingInterval = std::chrono::milliseconds (10000);

        auto socket = std::make_shared<rtc::WebSocket> (cfg);
        std::weak_ptr<Net> weak = shared_from_this();

        socket->onOpen ([weak]
        {
            if (auto self = weak.lock())
                self->onOpen();
        });
        socket->onMessage ([weak] (rtc::message_variant msg)
        {
            if (auto self = weak.lock())
                if (auto* text = std::get_if<std::string> (&msg))
                    self->onMessage (*text);
        });
        socket->onClosed ([weak]
        {
            if (auto self = weak.lock())
                self->onClosed();
        });
        socket->onError ([weak] (std::string err)
        {
            if (auto self = weak.lock())
            {
                std::lock_guard<std::recursive_mutex> lock (self->m);
                if (! self->closed)
                    juce::Logger::writeToLog ("Flowline socket error: " + juce::String (err));
            }
        });

        ws = socket;
        reconnectAt = 0;
        try
        {
            socket->open (url);
        }
        catch (const std::exception& e)
        {
            reconnectAt = juce::Time::currentTimeMillis() + 3000;
            owner.setStatus (LiveStreamer::State::Reconnecting, tr ("Server unreachable: ", "Server nije dostupan: ") + e.what());
        }
    }

    void sendJson (const juce::var& obj) // call with m held
    {
        if (ws && ws->isOpen())
        {
            try { ws->send (juce::JSON::toString (obj, true).toStdString()); }
            catch (...) {}
        }
    }

    static juce::var obj (std::initializer_list<std::pair<const char*, juce::var>> fields)
    {
        auto* o = new juce::DynamicObject();
        for (auto& f : fields)
            o->setProperty (f.first, f.second);
        return juce::var (o);
    }

    void onOpen()
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        if (closed)
            return;
        auto msg = obj ({ { "type", "publish" }, { "token", juce::String (token) }, { "device", device::id() } });
        if (! sessionId.empty())
            msg.getDynamicObject()->setProperty ("id", juce::String (sessionId)); // resume: same link
        sendJson (msg);
    }

    void onClosed()
    {
        std::map<std::string, Peer> graveyard; // destroyed after the lock is released
        std::lock_guard<std::recursive_mutex> lock (m);
        if (closed || fatal)
            return;
        // studio internet dropped or the server restarted: listeners keep their
        // link, we come back to the same session id in a moment
        graveyard.swap (peers);
        owner.listeners = 0;
        owner.losslessListeners = 0;
        talkerId.clear();
        owner.talkActive = false;
        {
            const juce::ScopedLock sl (owner.textLock);
            owner.listenerNames.clear();
            owner.presence.clear();
            owner.knocks.clear();
            owner.talker.clear();
        }
        reconnectAt = juce::Time::currentTimeMillis() + 3000;
        owner.setStatus (LiveStreamer::State::Reconnecting, tr ("Lost the connection to the server. Playback in the studio is unaffected.", "Veza sa serverom je prekinuta. Reprodukcija u studiju radi normalno."));
    }

    void onMessage (const std::string& text)
    {
        const auto msg = juce::JSON::parse (juce::String::fromUTF8 (text.c_str()));
        const auto type = msg["type"].toString();

        std::vector<Peer> graveyard; // peer connections die after the lock is released
        std::lock_guard<std::recursive_mutex> lock (m);
        if (closed)
            return;

        if (type == "published")
        {
            sessionId = msg["id"].toString().toStdString();
            iceServers.clear();
            if (auto* list = msg["iceServers"].getArray())
                for (auto& s : *list)
                    addIceServer (s);
            owner.setLink (msg["url"].toString());
            {
                // timer: from the first "published" of this session (a resume keeps it)
                const juce::ScopedLock sl (owner.textLock);
                if (owner.liveSessionId != juce::String (sessionId))
                {
                    owner.liveSessionId = juce::String (sessionId);
                    owner.liveSince = juce::Time::currentTimeMillis();
                }
            }
            owner.setStatus (LiveStreamer::State::Live, {});
            sendAllow (owner.getAllowedUsers());
            sendNote (owner.getNote());
            sendMute (owner.isMutedForListeners());
        }
        else if (type == "listener-join")
        {
            createPeer (msg["listener"].toString().toStdString(), msg["name"].toString().toStdString(), graveyard);
        }
        else if (type == "answer")
        {
            auto it = peers.find (msg["from"].toString().toStdString());
            if (it != peers.end())
            {
                try { it->second.pc->setRemoteDescription (rtc::Description (msg["sdp"].toString().toStdString(), "answer")); }
                catch (const std::exception& e) { juce::Logger::writeToLog (juce::String ("Flowline bad answer: ") + e.what()); }
            }
        }
        else if (type == "listener-leave")
        {
            auto it = peers.find (msg["listener"].toString().toStdString());
            if (it != peers.end())
            {
                graveyard.push_back (std::move (it->second));
                peers.erase (it);
                countLossless();
                if (talkerId == msg["listener"].toString().toStdString())
                    setTalker ({}, {});
            }
        }
        else if (type == "listeners")
        {
            owner.listeners = (int) msg["count"];
            juce::StringArray names;
            if (auto* list = msg["names"].getArray())
                for (auto& n : *list)
                    names.add (n.toString());
            const juce::ScopedLock sl (owner.textLock);
            owner.listenerNames = names;
        }
        else if (type == "presence")
        {
            // server times -> this computer's clock (the two can differ)
            const auto offset = juce::Time::currentTimeMillis() - (juce::int64) msg["now"];
            std::vector<LiveStreamer::Presence> users;
            if (auto* list = msg["users"].getArray())
                for (auto& u : *list)
                    users.push_back ({ (int) u["id"], u["state"].toString(), (juce::int64) u["at"] + offset });
            std::vector<LiveStreamer::Knock> knocks;
            if (auto* list = msg["knocks"].getArray())
                for (auto& k : *list)
                    knocks.push_back ({ (int) k["id"], k["username"].toString(), (juce::int64) k["at"] + offset });
            const juce::ScopedLock sl (owner.textLock);
            owner.presence = std::move (users);
            owner.knocks = std::move (knocks);
        }
        else if (type == "comment")
        {
            const juce::ScopedLock sl (owner.textLock);
            owner.comments.insert (owner.comments.begin(), { msg["name"].toString(), msg["text"].toString(), juce::Time::currentTimeMillis() });
            if (owner.comments.size() > 50)
                owner.comments.resize (50);
            ++owner.commentCount;
        }
        else if (type == "error")
        {
            fatal = true;
            {
                const juce::ScopedLock sl (owner.textLock);
                owner.errorCode = msg["code"].toString();
            }
            // the site sends Serbian text; in English the known codes are translated here
            const auto code = msg["code"].toString();
            auto errText = msg["error"].toString();
            if (i18n::english())
                errText = code == "login"   ? juce::String ("Your sign-in has expired. Please sign in again.")
                     : code == "license" ? juce::String ("Your licence or free trial has ended.")
                     : code == "busy"    ? juce::String ("Too many open connections.")
                     : code == "device"  ? juce::String ("Your licence is locked to another computer.")
                     : code == "paused"  ? juce::String ("Flowline is paused for now. Try again a little later.")
                     : code == "stopped" ? juce::String ("The studio stopped this stream.")
                     : code == "update"  ? juce::String ("Please update Flowline from studioleflow.com/flowline.")
                                         : juce::String ("The server refused the stream. Try again.");
            owner.setStatus (LiveStreamer::State::Error, errText);
        }
    }

    void sendAllow (const std::vector<int>& ids)
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        if (closed || sessionId.empty())
            return; // sent right after "published" anyway
        juce::Array<juce::var> list;
        for (int id : ids)
            list.add (id);
        sendJson (obj ({ { "type", "allow" }, { "users", juce::var (list) } }));
    }

    void sendNote (const juce::String& text)
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        if (! closed && ! sessionId.empty())
            sendJson (obj ({ { "type", "note" }, { "text", text } }));
    }

    void sendMute (bool on)
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        if (! closed && ! sessionId.empty())
            sendJson (obj ({ { "type", "mute" }, { "on", on } }));
    }

    void addIceServer (const juce::var& s) // m held
    {
        auto u = s["urls"].toString();
        try
        {
            if (u.startsWith ("turn"))
            {
                // libdatachannel takes credentials inside the URL: turn:user:pass@host:port
                const auto scheme = u.upToFirstOccurrenceOf (":", true, false);
                const auto rest = u.fromFirstOccurrenceOf (":", false, false);
                u = scheme + juce::URL::addEscapeChars (s["username"].toString(), true) + ":"
                    + juce::URL::addEscapeChars (s["credential"].toString(), true) + "@" + rest;
            }
            iceServers.emplace_back (u.toStdString());
        }
        catch (...) {}
    }

    void createPeer (const std::string& listenerId, const std::string& name, std::vector<Peer>& graveyard) // m held
    {
        if (auto it = peers.find (listenerId); it != peers.end()) // a retry replaces the old connection
        {
            graveyard.push_back (std::move (it->second));
            peers.erase (it);
        }

        rtc::Configuration cfg;
        cfg.iceServers = iceServers;
        auto pc = std::make_shared<rtc::PeerConnection> (cfg);

        const uint32_t ssrc = randomSsrc();
        rtc::Description::Audio media ("audio", rtc::Description::Direction::SendOnly);
        media.addOpusCodec (kPayloadType, std::string (kOpusProfile));
        media.addSSRC (ssrc, "flowline", "flowline", "mix");
        auto track = pc->addTrack (media);

        auto rtpConfig = std::make_shared<rtc::RtpPacketizationConfig> (ssrc, "flowline", (uint8_t) kPayloadType,
                                                                         rtc::OpusRtpPacketizer::DefaultClockRate);
        auto packetizer = std::make_shared<rtc::OpusRtpPacketizer> (rtpConfig);
        packetizer->addToChain (std::make_shared<rtc::RtcpSrReporter> (rtpConfig));
        packetizer->addToChain (std::make_shared<rtc::RtcpNackResponder>());
        track->setMediaHandler (packetizer);

        std::weak_ptr<Net> weak = shared_from_this();
        std::weak_ptr<rtc::PeerConnection> weakPc = pc;

        // lossless: reliable + ordered, the page keeps its own buffer
        auto dc = pc->createDataChannel ("pcm");
        std::weak_ptr<rtc::DataChannel> weakDc = dc;
        dc->onOpen ([weak, weakDc]
        {
            auto self = weak.lock();
            auto d = weakDc.lock();
            if (! self || ! d)
                return;
            std::lock_guard<std::recursive_mutex> lock (self->m);
            if (! self->closed)
                self->sendLosslessState (d);
        });
        dc->onMessage ([weak, listenerId, weakDc] (rtc::message_variant msg)
        {
            auto self = weak.lock();
            auto* text = std::get_if<std::string> (&msg);
            if (! self || text == nullptr)
                return;
            const auto v = juce::JSON::parse (juce::String::fromUTF8 (text->c_str()));
            std::lock_guard<std::recursive_mutex> lock (self->m);
            auto it = self->peers.find (listenerId);
            if (self->closed || it == self->peers.end() || it->second.pcm != weakDc.lock())
                return;
            if (v.hasProperty ("pcm"))
                it->second.wantsPcm = (bool) v["pcm"];
            self->countLossless();
        });
        // talkback: late voice is useless, so no retransmits and no ordering
        rtc::DataChannelInit talkInit;
        talkInit.reliability.unordered = true;
        talkInit.reliability.maxRetransmits = 0;
        auto talk = pc->createDataChannel ("talk", talkInit);
        std::weak_ptr<rtc::DataChannel> weakTalk = talk;
        talk->onOpen ([weak, weakTalk]
        {
            auto self = weak.lock();
            auto d = weakTalk.lock();
            if (! self || ! d)
                return;
            std::lock_guard<std::recursive_mutex> lock (self->m);
            if (! self->closed)
                self->sendTalkState (d);
        });
        talk->onMessage ([weak, listenerId, weakTalk] (rtc::message_variant msg)
        {
            auto self = weak.lock();
            if (! self)
                return;
            std::lock_guard<std::recursive_mutex> lock (self->m);
            auto it = self->peers.find (listenerId);
            if (self->closed || it == self->peers.end() || it->second.talk != weakTalk.lock())
                return;
            if (auto* bin = std::get_if<rtc::binary> (&msg))
                self->onTalkPacket (listenerId, *bin);
            else if (auto* text = std::get_if<std::string> (&msg))
            {
                const auto v = juce::JSON::parse (juce::String::fromUTF8 (text->c_str()));
                if (v.hasProperty ("talk") && ! (bool) v["talk"] && self->talkerId == listenerId)
                    self->setTalker ({}, {});
            }
        });
        pc->onGatheringStateChange ([weak, weakPc, listenerId] (rtc::PeerConnection::GatheringState state)
        {
            if (state != rtc::PeerConnection::GatheringState::Complete)
                return;
            auto self = weak.lock();
            auto p = weakPc.lock();
            if (! self || ! p)
                return;
            auto desc = p->localDescription();
            if (! desc)
                return;
            std::lock_guard<std::recursive_mutex> lock (self->m);
            if (self->closed)
                return;
            // complete SDP with all candidates (no trickle): simpler, one round trip
            self->sendJson (obj ({ { "type", "offer" }, { "to", juce::String (listenerId) },
                                   { "sdp", juce::String (std::string (*desc)) } }));
        });

        peers[listenerId] = Peer { pc, track, dc, false, talk, name };
        countLossless();
        pc->setLocalDescription(); // creates the offer, starts gathering
    }

    // ---- talkback (m held in all of these)
    void sendTalkState (const std::shared_ptr<rtc::DataChannel>& dc)
    {
        if (! dc || ! dc->isOpen())
            return;
        juce::String name;
        if (auto it = peers.find (talkerId); it != peers.end())
            name = juce::String::fromUTF8 (it->second.name.c_str());
        try { dc->send (juce::JSON::toString (obj ({ { "type", "talkback" }, { "on", owner.talkback.load() }, { "talker", name } }), true).toStdString()); }
        catch (...) {}
    }

    void broadcastTalkState()
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        if (closed)
            return;
        for (auto& [id, peer] : peers)
            sendTalkState (peer.talk);
    }

    void setTalker (const std::string& id, const std::string& name)
    {
        talkerId = id;
        owner.talkActive = ! id.empty();
        {
            const juce::ScopedLock sl (owner.textLock);
            owner.talker = juce::String::fromUTF8 (name.c_str());
        }
        broadcastTalkState();
    }

    // packet: 'F','T', version 1, flags, u32 seq (LE), then int16 LE mono samples at 16 kHz
    void onTalkPacket (const std::string& from, const rtc::binary& bin)
    {
        if (! owner.talkback.load() || bin.size() < 10 || bin.size() > 8 + 2 * 1600
            || bin[0] != std::byte { 'F' } || bin[1] != std::byte { 'T' } || bin[2] != std::byte { 1 })
            return;
        const auto now = juce::Time::currentTimeMillis();
        if (talkerId != from)
        {
            if (! talkerId.empty() && now - talkerLastMs < kTalkHoldMs)
                return; // someone else has the floor
            auto it = peers.find (from);
            setTalker (from, it != peers.end() ? it->second.name : std::string());
        }
        talkerLastMs = now;
        const int n = (int) (bin.size() - 8) / 2;
        std::vector<int16_t> s ((size_t) n);
        std::memcpy (s.data(), bin.data() + 8, (size_t) n * 2); // little-endian on every target
        owner.writeTalk (s.data(), n);
        ++owner.talkPackets;
    }

    void releaseTalk()
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        if (! closed && ! talkerId.empty())
            setTalker ({}, {});
    }

    // encoder thread, every loop: let go of the floor when the packets stop
    void talkTick()
    {
        if (! owner.talkActive.load())
            return;
        std::lock_guard<std::recursive_mutex> lock (m);
        if (! closed && ! talkerId.empty() && juce::Time::currentTimeMillis() - talkerLastMs > kTalkHoldMs)
            setTalker ({}, {});
    }

    void sendFrame (const unsigned char* data, int size, double seconds)
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        if (closed)
            return;
        for (auto& [id, peer] : peers)
        {
            if (peer.track && peer.track->isOpen())
            {
                try
                {
                    peer.track->sendFrame (reinterpret_cast<const std::byte*> (data), (size_t) size,
                                           rtc::FrameInfo (std::chrono::duration<double> (seconds)));
                }
                catch (...) {}
            }
        }
    }

    // tells one page what the studio offers: {"type":"lossless","on":..,"rate":..,"bits":24}
    void sendLosslessState (const std::shared_ptr<rtc::DataChannel>& dc, const char* reason = nullptr) // m held
    {
        if (! dc || ! dc->isOpen())
            return;
        auto o = obj ({ { "type", "lossless" }, { "on", owner.lossless.load() },
                        { "rate", (int) std::lround (owner.hostSampleRate.load()) }, { "bits", 24 } });
        if (reason != nullptr)
            o.getDynamicObject()->setProperty ("reason", reason);
        try { dc->send (juce::JSON::toString (o, true).toStdString()); }
        catch (...) {}
    }

    void broadcastLosslessState()
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        if (closed)
            return;
        for (auto& [id, peer] : peers)
        {
            if (! owner.lossless.load())
                peer.wantsPcm = false;
            sendLosslessState (peer.pcm);
        }
        countLossless();
    }

    void countLossless() // m held
    {
        int n = 0;
        for (auto& [id, peer] : peers)
            n += peer.wantsPcm && peer.pcm && peer.pcm->isOpen() ? 1 : 0;
        owner.losslessListeners = n;
    }

    bool anyoneWantsPcm()
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        for (auto& [id, peer] : peers)
            if (peer.wantsPcm)
                return true;
        return false;
    }

    void sendPcm (const std::byte* data, size_t size)
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        if (closed)
            return;
        bool changed = false;
        for (auto& [id, peer] : peers)
        {
            if (! peer.wantsPcm || ! peer.pcm || ! peer.pcm->isOpen())
                continue;
            if (peer.pcm->bufferedAmount() > kPcmBacklogLimit)
            {
                // their connection (or ours) can't carry it: back to Opus for them
                peer.wantsPcm = false;
                changed = true;
                const bool was = owner.lossless.load();
                sendLosslessStateOff (peer.pcm, was);
                continue;
            }
            try { peer.pcm->send (data, size); }
            catch (...) {}
        }
        if (changed)
            countLossless();
    }

    void sendLosslessStateOff (const std::shared_ptr<rtc::DataChannel>& dc, bool offered) // m held
    {
        if (! dc || ! dc->isOpen())
            return;
        auto o = obj ({ { "type", "lossless" }, { "on", offered }, { "rate", (int) std::lround (owner.hostSampleRate.load()) },
                        { "bits", 24 }, { "reason", "slow" } });
        try { dc->send (juce::JSON::toString (o, true).toStdString()); }
        catch (...) {}
    }

    bool dueForReconnect()
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        return ! closed && ! fatal && reconnectAt != 0 && juce::Time::currentTimeMillis() >= reconnectAt;
    }

    bool isFatal()
    {
        std::lock_guard<std::recursive_mutex> lock (m);
        return fatal;
    }

    void close()
    {
        std::shared_ptr<rtc::WebSocket> socket;
        std::map<std::string, Peer> old;
        {
            std::lock_guard<std::recursive_mutex> lock (m);
            if (closed)
                return;
            sendJson (obj ({ { "type", "stop" } })); // listeners see "Studio je zaustavio prenos"
            closed = true;
            socket = std::move (ws);
            old.swap (peers);
        }
        for (auto& [id, peer] : old)
            if (peer.pc)
                peer.pc->close();
        if (socket)
            socket->close();
    }
};

//==============================================================================
// Encoder thread: FIFO -> 48 kHz -> 10 ms stereo Opus frames -> every listener.
struct LiveStreamer::Impl : private juce::Thread
{
    LiveStreamer& owner;
    std::shared_ptr<Net> net;
    OpusEncoder* encoder = nullptr;
    juce::LagrangeInterpolator resamplerL, resamplerR;
    std::vector<float> inL, inR, outL, outR, scratchL, scratchR;
    std::vector<float> pcmL, pcmR;          // native-rate copy for lossless
    std::vector<std::byte> pcmPacket;
    uint32_t pcmSeq = 0;
    std::vector<float> interleaved = std::vector<float> (kFrameSamples * 2);
    unsigned char packet[4000];
    double seconds = 0.0, lastRate = 0.0;
    int appliedBitrate = 0;

    explicit Impl (LiveStreamer& o) : juce::Thread ("Flowline"), owner (o) {}
    ~Impl() override { end(); }

    bool begin (const juce::String& server, const juce::String& token)
    {
        end();
        int err = 0;
        encoder = opus_encoder_create (kOpusRate, 2, OPUS_APPLICATION_AUDIO, &err);
        if (err != OPUS_OK || encoder == nullptr)
            return false;
        appliedBitrate = owner.bitrate.load();
        opus_encoder_ctl (encoder, OPUS_SET_BITRATE (appliedBitrate));
        opus_encoder_ctl (encoder, OPUS_SET_SIGNAL (OPUS_SIGNAL_MUSIC));
        opus_encoder_ctl (encoder, OPUS_SET_COMPLEXITY (8));
        opus_encoder_ctl (encoder, OPUS_SET_VBR (1));
        opus_encoder_ctl (encoder, OPUS_SET_INBAND_FEC (1));
        opus_encoder_ctl (encoder, OPUS_SET_PACKET_LOSS_PERC (5));

        inL.clear(); inR.clear(); outL.clear(); outR.clear(); pcmL.clear(); pcmR.clear();
        pcmSeq = 0;
        resamplerL.reset(); resamplerR.reset();
        seconds = 0.0;
        lastRate = 0.0;

        net = std::make_shared<Net> (owner, toWsUrl (server), token.toStdString());
        net->connect();
        startThread (juce::Thread::Priority::high);
        return true;
    }

    void end()
    {
        stopThread (2000);
        if (net)
        {
            net->close();
            net.reset();
        }
        if (encoder != nullptr)
        {
            opus_encoder_destroy (encoder);
            encoder = nullptr;
        }
    }

    void run() override
    {
        while (! threadShouldExit())
        {
            if (net->isFatal())
            {
                owner.active = false; // login expired / no licence: stop, the editor shows why
                return;
            }
            if (net->dueForReconnect())
                net->connect();
            net->talkTick();

            if (! drainFifo())
            {
                wait (3);
                continue;
            }
            sendLossless();
            resampleTo48k();
            encodeFrames();
        }
    }

    bool drainFifo()
    {
        const int ready = owner.fifo.getNumReady();
        if (ready <= 0)
            return false;
        int s1, n1, s2, n2;
        owner.fifo.prepareToRead (ready, s1, n1, s2, n2);
        const bool wantPcm = owner.lossless.load() && net->anyoneWantsPcm();
        if (! wantPcm)
        {
            pcmL.clear();
            pcmR.clear();
        }
        auto append = [this, wantPcm] (int start, int n)
        {
            if (n <= 0)
                return;
            const float* l = owner.fifoBuffer.getReadPointer (0, start);
            const float* r = owner.fifoBuffer.getReadPointer (1, start);
            inL.insert (inL.end(), l, l + n);
            inR.insert (inR.end(), r, r + n);
            if (wantPcm)
            {
                pcmL.insert (pcmL.end(), l, l + n);
                pcmR.insert (pcmR.end(), r, r + n);
            }
        };
        append (s1, n1);
        append (s2, n2);
        owner.fifo.finishedRead (n1 + n2);
        return true;
    }

    // 10 ms chunks: header (16 bytes) + interleaved 24-bit little-endian
    //   0 'F' 1 'L' 2 version=1 3 channels=2 | 4..7 sample rate | 8..11 seq | 12..13 frames | 14 bits=24 | 15 flags
    void sendLossless()
    {
        const int rate = (int) std::lround (owner.hostSampleRate.load());
        const int chunk = juce::jmax (1, rate / 100);
        const bool silent = owner.mutedForListeners.load();
        size_t offset = 0;
        while (pcmL.size() - offset >= (size_t) chunk)
        {
            pcmPacket.resize (16 + (size_t) chunk * 6);
            auto* p = reinterpret_cast<uint8_t*> (pcmPacket.data());
            auto put32 = [] (uint8_t* d, uint32_t v) { d[0] = (uint8_t) v; d[1] = (uint8_t) (v >> 8); d[2] = (uint8_t) (v >> 16); d[3] = (uint8_t) (v >> 24); };
            p[0] = 'F'; p[1] = 'L'; p[2] = 1; p[3] = 2;
            put32 (p + 4, (uint32_t) rate);
            put32 (p + 8, pcmSeq++);
            p[12] = (uint8_t) chunk; p[13] = (uint8_t) (chunk >> 8);
            p[14] = 24; p[15] = 0;
            auto* d = p + 16;
            for (int i = 0; i < chunk; ++i)
            {
                for (int ch = 0; ch < 2; ++ch)
                {
                    const float x = silent ? 0.0f : (ch == 0 ? pcmL : pcmR)[offset + (size_t) i];
                    const auto v = (int32_t) std::lround (juce::jlimit (-1.0f, 1.0f, x) * 8388607.0f);
                    *d++ = (uint8_t) v; *d++ = (uint8_t) (v >> 8); *d++ = (uint8_t) (v >> 16);
                }
            }
            net->sendPcm (pcmPacket.data(), pcmPacket.size());
            offset += (size_t) chunk;
        }
        pcmL.erase (pcmL.begin(), pcmL.begin() + (std::ptrdiff_t) offset);
        pcmR.erase (pcmR.begin(), pcmR.begin() + (std::ptrdiff_t) offset);
    }

    void resampleTo48k()
    {
        const double rate = owner.hostSampleRate.load();
        if (rate != lastRate)
        {
            resamplerL.reset();
            resamplerR.reset();
            lastRate = rate;
        }

        if (std::abs (rate - kOpusRate) < 0.5)
        {
            outL.insert (outL.end(), inL.begin(), inL.end());
            outR.insert (outR.end(), inR.begin(), inR.end());
            inL.clear();
            inR.clear();
            return;
        }

        const double ratio = rate / kOpusRate; // input samples per output sample
        const int available = (int) inL.size() - 4; // keep a few for the interpolator
        const int produce = available > 0 ? (int) (available / ratio) : 0;
        if (produce <= 0)
            return;
        scratchL.resize ((size_t) produce);
        scratchR.resize ((size_t) produce);
        const int used = resamplerL.process (ratio, inL.data(), scratchL.data(), produce);
        resamplerR.process (ratio, inR.data(), scratchR.data(), produce);
        inL.erase (inL.begin(), inL.begin() + used);
        inR.erase (inR.begin(), inR.begin() + used);
        outL.insert (outL.end(), scratchL.begin(), scratchL.end());
        outR.insert (outR.end(), scratchR.begin(), scratchR.end());
    }

    void encodeFrames()
    {
        if (const int wanted = owner.bitrate.load(); wanted != appliedBitrate)
        {
            appliedBitrate = wanted;
            opus_encoder_ctl (encoder, OPUS_SET_BITRATE (appliedBitrate));
        }
        const bool silent = owner.mutedForListeners.load();
        size_t offset = 0;
        while (outL.size() - offset >= (size_t) kFrameSamples)
        {
            for (int i = 0; i < kFrameSamples; ++i)
            {
                interleaved[(size_t) i * 2] = silent ? 0.0f : outL[offset + (size_t) i];
                interleaved[(size_t) i * 2 + 1] = silent ? 0.0f : outR[offset + (size_t) i];
            }
            const int bytes = opus_encode_float (encoder, interleaved.data(), kFrameSamples, packet, (opus_int32) sizeof (packet));
            if (bytes > 0)
                net->sendFrame (packet, bytes, seconds);
            seconds += (double) kFrameSamples / kOpusRate;
            offset += (size_t) kFrameSamples;
        }
        outL.erase (outL.begin(), outL.begin() + (std::ptrdiff_t) offset);
        outR.erase (outR.begin(), outR.begin() + (std::ptrdiff_t) offset);
    }
};

//==============================================================================
LiveStreamer::LiveStreamer() : impl (std::make_unique<Impl> (*this)) {}

LiveStreamer::~LiveStreamer()
{
    stop();
}

void LiveStreamer::setHostSampleRate (double sampleRate)
{
    if (sampleRate > 0)
        hostSampleRate = sampleRate;
}

void LiveStreamer::pushAudio (const float* left, const float* right, int numSamples) noexcept
{
    if (! active.load (std::memory_order_relaxed))
        return;
    int s1, n1, s2, n2;
    fifo.prepareToWrite (numSamples, s1, n1, s2, n2); // less than asked when full: the rest is dropped
    if (n1 > 0)
    {
        fifoBuffer.copyFrom (0, s1, left, n1);
        fifoBuffer.copyFrom (1, s1, right, n1);
    }
    if (n2 > 0)
    {
        fifoBuffer.copyFrom (0, s2, left + n1, n2);
        fifoBuffer.copyFrom (1, s2, right + n1, n2);
    }
    fifo.finishedWrite (n1 + n2);
}

void LiveStreamer::start (const juce::String& serverUrl, const juce::String& loginToken)
{
    if (loginToken.isEmpty())
    {
        setStatus (State::Error, tr ("Sign in to your account.", "Prijavite se na nalog."));
        return;
    }
    stop();
    {
        const juce::ScopedLock sl (textLock);
        errorCode.clear();
        comments.clear();
        liveSessionId.clear();
    }
    liveSince = 0;
    commentCount = 0;
    setLink ({});
    listeners = 0;
    losslessListeners = 0;
    fifo.reset();
    setStatus (State::Connecting, {});
    active = true;
    if (! impl->begin (serverUrl, loginToken))
    {
        active = false;
        setStatus (State::Error, tr ("The Opus encoder could not start.", "Opus enkoder nije mogao da se pokrene."));
    }
}

void LiveStreamer::stop()
{
    const bool wasActive = active.exchange (false);
    impl->end();
    listeners = 0;
    losslessListeners = 0;
    liveSince = 0;
    setLink ({});
    {
        const juce::ScopedLock sl (textLock);
        listenerNames.clear();
        presence.clear();
        knocks.clear();
        talker.clear();
    }
    talkActive = false;
    if (wasActive || state.load() != State::Error)
        setStatus (State::Off, {});
}

juce::String LiveStreamer::getLink() const
{
    const juce::ScopedLock sl (textLock);
    return link;
}

void LiveStreamer::setAllowedUsers (const std::vector<int>& userIds)
{
    {
        const juce::ScopedLock sl (textLock);
        allowedUsers = userIds;
    }
    if (impl->net) // message thread, like start/stop: net can't be swapped under us
        impl->net->sendAllow (userIds);
}

void LiveStreamer::setBitrate (int bps)
{
    bitrate = juce::jlimit (64000, 320000, bps);
}

void LiveStreamer::setLossless (bool on)
{
    lossless = on;
    if (impl->net)
        impl->net->broadcastLosslessState();
}

void LiveStreamer::setTalkback (bool on)
{
    talkback = on;
    if (impl->net)
    {
        if (! on)
            impl->net->releaseTalk();
        impl->net->broadcastTalkState();
    }
}

juce::String LiveStreamer::getTalker() const
{
    const juce::ScopedLock sl (textLock);
    return talker;
}

void LiveStreamer::writeTalk (const int16_t* samples, int n) noexcept
{
    const uint32_t w = talkWrite.load (std::memory_order_relaxed);
    const uint32_t r = talkRead.load (std::memory_order_acquire);
    if (w - r + (uint32_t) n >= kTalkRing)
        return; // the studio side fell behind: drop rather than add delay
    for (int i = 0; i < n; ++i)
        talkRing[(w + (uint32_t) i) & (kTalkRing - 1)] = (float) samples[i] * (1.0f / 32768.0f);
    talkWrite.store (w + (uint32_t) n, std::memory_order_release);
}

void LiveStreamer::mixTalkback (float* left, float* right, int numSamples) noexcept
{
    const double rate = hostSampleRate.load();
    const float target = talkback.load() && talkActive.load() ? talkGain.load() : 0.0f;
    uint32_t r = talkRead.load (std::memory_order_relaxed);
    const uint32_t w = talkWrite.load (std::memory_order_acquire);
    uint32_t avail = w - r;

    if (! talkPlaying && target == 0.0f && talkEnv < 1.0e-4f)
    {
        talkRead.store (w, std::memory_order_release); // nothing to play: forget stale voice
        return;
    }
    // keep the delay short: start after 60 ms of voice, catch up past 250 ms
    if (! talkPlaying && avail >= 960)
        talkPlaying = true;
    if (avail > 4000)
    {
        r = w - 1280;
        avail = 1280;
    }

    const double step = kTalkRate / (rate > 0.0 ? rate : 48000.0);
    const float coef = (float) (1.0 / (0.008 * (rate > 0.0 ? rate : 48000.0))); // ~8 ms fade
    for (int i = 0; i < numSamples; ++i)
    {
        float v = 0.0f;
        if (talkPlaying)
        {
            talkFrac += step;
            while (talkFrac >= 1.0)
            {
                talkFrac -= 1.0;
                talkPrev = talkNext;
                if (r != w)
                    talkNext = talkRing[r++ & (kTalkRing - 1)];
                else
                {
                    talkPlaying = false; // ran dry: wait for 60 ms again
                    talkNext *= 0.5f;
                }
            }
            v = talkPrev + (talkNext - talkPrev) * (float) talkFrac;
        }
        talkEnv += (target - talkEnv) * coef;
        const float out = v * talkEnv;
        left[i] += out;
        if (right != nullptr && right != left)
            right[i] += out;
    }
    talkRead.store (r, std::memory_order_release);
}

void LiveStreamer::setMutedForListeners (bool on)
{
    mutedForListeners = on;
    if (impl->net)
        impl->net->sendMute (on);
}

void LiveStreamer::setNote (const juce::String& text)
{
    const auto t = text.trim().substring (0, 200);
    {
        const juce::ScopedLock sl (textLock);
        note = t;
    }
    if (impl->net)
        impl->net->sendNote (t);
}

juce::String LiveStreamer::getNote() const
{
    const juce::ScopedLock sl (textLock);
    return note;
}

std::vector<LiveStreamer::Comment> LiveStreamer::getComments() const
{
    const juce::ScopedLock sl (textLock);
    return comments;
}

std::vector<int> LiveStreamer::getAllowedUsers() const
{
    const juce::ScopedLock sl (textLock);
    return allowedUsers;
}

juce::StringArray LiveStreamer::getListenerNames() const
{
    const juce::ScopedLock sl (textLock);
    return listenerNames;
}

std::vector<LiveStreamer::Presence> LiveStreamer::getPresence() const
{
    const juce::ScopedLock sl (textLock);
    return presence;
}

std::vector<LiveStreamer::Knock> LiveStreamer::getKnocks() const
{
    const juce::ScopedLock sl (textLock);
    return knocks;
}

juce::String LiveStreamer::getErrorCode() const
{
    const juce::ScopedLock sl (textLock);
    return errorCode;
}

juce::String LiveStreamer::getMessage() const
{
    const juce::ScopedLock sl (textLock);
    return message;
}

void LiveStreamer::setStatus (State s, const juce::String& m)
{
    {
        const juce::ScopedLock sl (textLock);
        message = m;
    }
    state = s;
}

void LiveStreamer::setLink (const juce::String& l)
{
    const juce::ScopedLock sl (textLock);
    link = l;
}
