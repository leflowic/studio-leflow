#pragma once

#include <juce_audio_processors/juce_audio_processors.h>
#include "PluginProcessor.h"
#include "FlowlineLookAndFeel.h"
#include "I18n.h"
#include <array>

// A clickable list of site users (search results / chosen listeners).
class UserRows : public juce::Component
{
public:
    std::function<void (const SiteUser&)> onAction;
    std::function<juce::String (const SiteUser&)> statusFor; // e.g. "sluša" / "pozvan"
    juce::String actionText, emptyText;

    void setRows (std::vector<SiteUser> r);
    const std::vector<SiteUser>& getRows() const { return rows; }
    static constexpr int rowHeight = 36;

    void paint (juce::Graphics&) override;
    void mouseMove (const juce::MouseEvent&) override;
    void mouseExit (const juce::MouseEvent&) override;
    void mouseUp (const juce::MouseEvent&) override;

private:
    std::vector<SiteUser> rows;
    int hover = -1;
};

// Stereo output meter: what the listeners receive (a real live value).
class LevelMeter : public juce::Component
{
public:
    void push (float peakL, float peakR, double dtSeconds);
    void setLoudness (float lufs) { loudness = lufs; } // momentary, -inf when silent
    void paint (juce::Graphics&) override;

private:
    float level[2] { -60.0f, -60.0f }, hold[2] { -60.0f, -60.0f };
    double holdAge[2] { 0.0, 0.0 };
    float loudness = -100.0f;
};

// Newest comments from listeners.
class CommentList : public juce::Component
{
public:
    void setComments (std::vector<LiveStreamer::Comment> c);
    void paint (juce::Graphics&) override;

private:
    std::vector<LiveStreamer::Comment> comments;
};

// "Nedavno: ana · marko" - one click re-invites.
class RecentRow : public juce::Component
{
public:
    std::function<void (const SiteUser&)> onPick;
    juce::String lead; // "Nedavno:" / "Želi da sluša:"
    bool highlight = false; // the lead in oak: someone is waiting
    void setUsers (std::vector<SiteUser> u);
    bool isEmpty() const { return users.empty(); }
    void paint (juce::Graphics&) override;
    void mouseMove (const juce::MouseEvent&) override;
    void mouseExit (const juce::MouseEvent&) override;
    void mouseUp (const juce::MouseEvent&) override;

private:
    int hitTestUser (int x) const;
    std::vector<SiteUser> users;
    std::vector<juce::Range<int>> spans;
    int hover = -1;
};

// Two screens: sign in with the site account, then pick listeners and stream.
// Laid out at 900 x 760; the editor below scales it to whatever size the window is dragged to.
class FlowlineView : public juce::Component, private juce::Timer
{
public:
    explicit FlowlineView (LeFlowLiveProcessor&);
    ~FlowlineView() override;

    void paint (juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;
    void refresh();
    void showScreen();
    bool loggedIn() const;

    void doLogin();
    void doLogout (const juce::String& reason);
    void fetchAccount();
    void runSearch();
    void addListener (const SiteUser&);
    void removeListener (const SiteUser&);
    void updateRowLists();
    void setQuality (int bps);
    void applyLanguage();   // (re)sets every fixed text in the current language
    void chooseLanguage (bool english);
    bool choosingLanguage() const;

    FlowlineLookAndFeel lnf;
    LeFlowLiveProcessor& processor;
    juce::TooltipWindow tooltips { this, 700 };
    // loudness readout: the last 400 ms of K-weighted energy (momentary LUFS)
    std::array<double, 12> loudEnergy {};
    std::array<int, 12> loudSamples {};
    int loudPos = 0;
    juce::Image logo;

    // header
    juce::Label accountLabel, licenseLabel;
    juce::TextButton logoutButton, languageButton, avatarButton;
    void showAccountMenu();

    // first start: pick a language
    juce::TextButton englishButton { "English" }, serbianButton { "Srpski" };

    // sign-in screen
    juce::Label loginIntro, userCaption, passCaption, loginMessage;
    juce::TextEditor userEditor, passEditor;
    juce::TextButton loginButton;
    juce::HyperlinkButton registerLink;
    bool loginBusy = false;

    // stream
    juce::Label statusLabel, timerLabel, messageLabel, linkLabel;
    juce::TextButton startButton, stopButton, copyButton, trialButton, moveButton;
    bool moveBusy = false;
    juce::String moveError;
    void moveLicenseHere();
    bool trialBusy = false;
    juce::String trialError;
    void startTrial();
    juce::ToggleButton muteToggle, losslessToggle;
    // talkback (0.7): on/off, how loud the client's voice is here, who is talking
    juce::ToggleButton talkToggle;
    juce::Slider talkSlider;
    juce::Label talkLabel;

    // listeners
    juce::Label listenersCountLabel, hintLabel;
    juce::TextEditor searchEditor;
    RecentRow recentRow, knockRow;
    juce::String knockKey; // which knocks the row shows, to rebuild it only on change
    UserRows resultRows, allowedRows;
    std::vector<SiteUser> searchResults;
    int searchSeq = 0;
    bool searchAnswered = false;
    juce::int64 searchDueAt = 0;

    // right column
    LevelMeter meter;
    juce::TextButton quality128 { "128" }, quality192 { "192" }, quality256 { "256" }, quality320 { "320" };
    juce::Label qualityHint, losslessHint, noteCurrent, commentsCountLabel;
    juce::TextEditor noteEditor;
    juce::TextButton noteButton, noteClear;
    CommentList commentList;

    int statusLevel = 0;
    juce::Colour statusColour;
    int copiedTicks = 0;
    int tick = 0;
    juce::int64 nextAccountCheck = 0;
    juce::String lastHandledError;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (FlowlineView)
};

// The plugin window: holds the view and scales it (80 % to 200 %, aspect locked, size remembered).
class LeFlowLiveEditor : public juce::AudioProcessorEditor
{
public:
    explicit LeFlowLiveEditor (LeFlowLiveProcessor&);
    void resized() override;

private:
    LeFlowLiveProcessor& proc;
    FlowlineView view;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (LeFlowLiveEditor)
};
