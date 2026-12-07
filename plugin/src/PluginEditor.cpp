#include "PluginEditor.h"

// Studio LeFlow palette: anthracite + natural oak (same tokens as the site).
namespace palette
{
    const juce::Colour bg { 0xff161718 };
    const juce::Colour card { 0xff1e2021 };
    const juce::Colour border { 0xff34373a };
    const juce::Colour text { 0xfff1efeb };
    const juce::Colour muted { 0xffa3a19c };
    const juce::Colour oak { 0xffc9a27a };
    const juce::Colour amber { 0xfff59e0b };
    const juce::Colour red { 0xffef4444 };
}

static juce::PropertiesFile::Options settingsOptions()
{
    juce::PropertiesFile::Options o;
    o.applicationName = "LeFlowLive";
    o.folderName = "Studio LeFlow";
    o.filenameSuffix = ".settings";
    o.osxLibrarySubFolder = "Application Support";
    return o;
}

LeFlowLiveEditor::LeFlowLiveEditor (LeFlowLiveProcessor& p)
    : AudioProcessorEditor (&p), processor (p)
{
    settings = std::make_unique<juce::PropertiesFile> (settingsOptions());

    auto styleButton = [] (juce::TextButton& b, bool primary)
    {
        b.setColour (juce::TextButton::buttonColourId, primary ? palette::oak : palette::card);
        b.setColour (juce::TextButton::buttonOnColourId, primary ? palette::oak : palette::card);
        b.setColour (juce::TextButton::textColourOffId, primary ? palette::bg : palette::text);
        b.setColour (juce::TextButton::textColourOnId, primary ? palette::bg : palette::text);
        b.setColour (juce::ComboBox::outlineColourId, palette::border);
    };
    styleButton (startButton, true);
    styleButton (copyButton, false);
    styleButton (stopButton, false);

    auto styleLabel = [] (juce::Label& l, juce::Colour c, float size)
    {
        l.setColour (juce::Label::textColourId, c);
        l.setFont (juce::FontOptions (size));
        l.setJustificationType (juce::Justification::centredLeft);
    };
    styleLabel (statusLabel, palette::text, 15.0f);
    styleLabel (listenersLabel, palette::muted, 13.0f);
    styleLabel (messageLabel, palette::muted, 12.0f);
    styleLabel (linkLabel, palette::oak, 13.0f);
    styleLabel (serverCaption, palette::muted, 11.0f);
    styleLabel (keyCaption, palette::muted, 11.0f);
    serverCaption.setText ("Server", juce::dontSendNotification);
    keyCaption.setText ("Ključ za prenos", juce::dontSendNotification);
    messageLabel.setMinimumHorizontalScale (1.0f);

    for (auto* e : { &serverEditor, &keyEditor })
    {
        e->setColour (juce::TextEditor::backgroundColourId, palette::card);
        e->setColour (juce::TextEditor::textColourId, palette::text);
        e->setColour (juce::TextEditor::outlineColourId, palette::border);
        e->setColour (juce::TextEditor::focusedOutlineColourId, palette::oak);
        e->setFont (juce::FontOptions (13.0f));
        e->onFocusLost = [this] { saveSettings(); };
        e->onReturnKey = [this] { saveSettings(); };
    }
    serverEditor.setText (settings->getValue ("server", "https://studioleflow.com"), false);
    keyEditor.setPasswordCharacter ((juce::juce_wchar) 0x2022);
    keyEditor.setText (settings->getValue ("key"), false);

    startButton.onClick = [this]
    {
        saveSettings();
        processor.getStreamer().start (serverEditor.getText().trim(), keyEditor.getText().trim());
        refresh();
    };
    stopButton.onClick = [this]
    {
        processor.getStreamer().stop();
        refresh();
    };
    copyButton.onClick = [this]
    {
        const auto link = processor.getStreamer().getLink();
        if (link.isNotEmpty())
        {
            juce::SystemClipboard::copyTextToClipboard (link);
            copiedTicks = 15; // "Kopirano" for 1.5 s
            refresh();
        }
    };

    for (auto* c : std::initializer_list<juce::Component*> { &startButton, &copyButton, &stopButton, &statusLabel, &listenersLabel,
                                                            &messageLabel, &linkLabel, &serverCaption, &keyCaption, &serverEditor, &keyEditor })
        addAndMakeVisible (c);

    setSize (460, 330);
    refresh();
    startTimerHz (10);
}

LeFlowLiveEditor::~LeFlowLiveEditor()
{
    saveSettings();
}

void LeFlowLiveEditor::saveSettings()
{
    settings->setValue ("server", serverEditor.getText().trim());
    settings->setValue ("key", keyEditor.getText().trim());
    settings->saveIfNeeded();
}

void LeFlowLiveEditor::timerCallback()
{
    if (copiedTicks > 0)
        --copiedTicks;
    refresh();
}

void LeFlowLiveEditor::refresh()
{
    auto& s = processor.getStreamer();
    const auto state = s.getState();

    juce::String label;
    switch (state)
    {
        case LiveStreamer::State::Off:          label = "Prenos nije pokrenut"; statusLevel = 0; statusColour = palette::muted; break;
        case LiveStreamer::State::Connecting:   label = "Povezivanje";         statusLevel = 1; statusColour = palette::amber; break;
        case LiveStreamer::State::Live:         label = "Uživo";               statusLevel = 3; statusColour = palette::oak;   break;
        case LiveStreamer::State::Reconnecting: label = "Veza prekinuta, ponovo se povezujem"; statusLevel = 1; statusColour = palette::amber; break;
        case LiveStreamer::State::Error:        label = "Greška";              statusLevel = 3; statusColour = palette::red;   break;
    }
    statusLabel.setText (label, juce::dontSendNotification);
    statusLabel.setColour (juce::Label::textColourId, state == LiveStreamer::State::Live ? palette::oak
                                                      : state == LiveStreamer::State::Error ? palette::red : palette::text);

    const int n = s.getListenerCount();
    listenersLabel.setText (s.isActive() ? (n == 1 ? juce::String ("1 slušalac") : juce::String (n) + " slušalaca") : juce::String(),
                            juce::dontSendNotification);
    messageLabel.setText (s.getMessage(), juce::dontSendNotification);

    const auto link = s.getLink();
    linkLabel.setText (link.isNotEmpty() ? link : juce::String ("Link se pojavljuje kad se prenos pokrene"), juce::dontSendNotification);
    linkLabel.setColour (juce::Label::textColourId, link.isNotEmpty() ? palette::oak : palette::muted);

    startButton.setEnabled (! s.isActive());
    stopButton.setEnabled (s.isActive());
    copyButton.setEnabled (link.isNotEmpty() && s.isActive());
    copyButton.setButtonText (copiedTicks > 0 ? "Kopirano" : "Kopiraj link");
    serverEditor.setEnabled (! s.isActive());
    keyEditor.setEnabled (! s.isActive());
    repaint (0, 0, getWidth(), 110);
}

void LeFlowLiveEditor::paint (juce::Graphics& g)
{
    g.fillAll (palette::bg);

    g.setColour (palette::text);
    g.setFont (juce::FontOptions (20.0f, juce::Font::bold));
    g.drawText ("LeFlow Live", 20, 16, 300, 26, juce::Justification::centredLeft);
    g.setColour (palette::oak);
    g.setFont (juce::FontOptions (11.0f));
    g.drawText ("STUDIO LEFLOW / MASTER", getWidth() - 220, 20, 200, 20, juce::Justification::centredRight);

    // level mark: three bars, the number lit says the state (same as the site)
    const int x = 20, baseY = 76;
    const int heights[] = { 5, 9, 13 };
    for (int i = 0; i < 3; ++i)
    {
        g.setColour (statusColour.withAlpha (i < statusLevel ? 1.0f : 0.25f));
        g.fillRect ((float) (x + i * 5), (float) (baseY - heights[i]), 3.0f, (float) heights[i]);
    }

    g.setColour (palette::border);
    g.drawHorizontalLine (108, 20.0f, (float) getWidth() - 20.0f);
    g.drawHorizontalLine (228, 20.0f, (float) getWidth() - 20.0f);
}

void LeFlowLiveEditor::resized()
{
    statusLabel.setBounds (38, 58, 260, 22);
    listenersLabel.setBounds (getWidth() - 160, 58, 140, 22);
    listenersLabel.setJustificationType (juce::Justification::centredRight);
    messageLabel.setBounds (20, 82, getWidth() - 40, 20);

    linkLabel.setBounds (20, 118, getWidth() - 40, 22);
    startButton.setBounds (20, 150, 140, 34);
    copyButton.setBounds (168, 150, 130, 34);
    stopButton.setBounds (306, 150, 134, 34);

    serverCaption.setBounds (20, 238, 200, 16);
    serverEditor.setBounds (20, 256, 240, 28);
    keyCaption.setBounds (272, 238, 168, 16);
    keyEditor.setBounds (272, 256, 168, 28);
}
