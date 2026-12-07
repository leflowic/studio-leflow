#pragma once

#include <juce_audio_processors/juce_audio_processors.h>
#include "PluginProcessor.h"

// A clickable list of site users (search results / chosen listeners).
class UserRows : public juce::Component
{
public:
    std::function<void (const SiteUser&)> onAction;
    juce::String actionText, emptyText;

    void setRows (std::vector<SiteUser> r);
    const std::vector<SiteUser>& getRows() const { return rows; }
    static constexpr int rowHeight = 28;

    void paint (juce::Graphics&) override;
    void mouseMove (const juce::MouseEvent&) override;
    void mouseExit (const juce::MouseEvent&) override;
    void mouseUp (const juce::MouseEvent&) override;

private:
    std::vector<SiteUser> rows;
    int hover = -1;
};

// Two screens: sign in with the site account, then pick listeners and stream.
class LeFlowLiveEditor : public juce::AudioProcessorEditor, private juce::Timer
{
public:
    explicit LeFlowLiveEditor (LeFlowLiveProcessor&);
    ~LeFlowLiveEditor() override;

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

    LeFlowLiveProcessor& processor;

    // header
    juce::Label accountLabel;
    juce::TextButton logoutButton { "Odjava" };

    // sign-in screen
    juce::Label loginTitle, loginIntro, userCaption, passCaption, loginMessage;
    juce::TextEditor userEditor, passEditor;
    juce::TextButton loginButton { "Prijavi se" };
    juce::HyperlinkButton registerLink;
    bool loginBusy = false;

    // main screen
    juce::Label licenseLabel, listenersCaption, hintLabel;
    juce::TextEditor searchEditor;
    UserRows resultRows, allowedRows;
    std::vector<SiteUser> searchResults;
    int searchSeq = 0;
    bool searchAnswered = false; // results for the current text are in (shown even when empty)
    juce::int64 searchDueAt = 0;

    juce::TextButton startButton { "Pokreni prenos" };
    juce::TextButton copyButton { "Kopiraj link" };
    juce::TextButton stopButton { "Zaustavi prenos" };
    juce::Label linkLabel, statusLabel, listenersLabel, messageLabel;

    int statusLevel = 0;
    juce::Colour statusColour;
    int copiedTicks = 0;
    juce::int64 nextAccountCheck = 0;
    juce::String lastHandledError;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (LeFlowLiveEditor)
};
