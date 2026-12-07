#include "PluginEditor.h"
#include "BinaryData.h"

// UTF-8 text (JUCE reads a plain const char* as Latin-1; sources build with /utf-8)
static juce::String T (const char* s) { return juce::String::fromUTF8 (s); }

namespace
{
    constexpr int W = 780;
    constexpr int H = 610;
    constexpr int pad = 24;
    constexpr int colSplit = 476;            // left | right column divider
    constexpr int leftW = colSplit - pad - 12;
    constexpr int rightX = colSplit + 12;
    constexpr int rightW = W - pad - rightX;
    constexpr int maxResultRows = 4;
    constexpr int allowedVisibleRows = 4;

    void styleLabel (juce::Label& l, const juce::Font& f, juce::Colour c, juce::Justification j = juce::Justification::centredLeft)
    {
        l.setFont (f);
        l.setColour (juce::Label::textColourId, c);
        l.setJustificationType (j);
        l.setMinimumHorizontalScale (1.0f);
        l.setBorderSize ({});
    }

    void styleEditor (juce::TextEditor& e)
    {
        e.setFont (fonts::ui (15.0f));
        e.setIndents (12, 0);
        e.setColour (juce::TextEditor::backgroundColourId, juce::Colours::transparentBlack);
        e.setColour (juce::TextEditor::outlineColourId, juce::Colours::transparentBlack);
        e.setColour (juce::TextEditor::focusedOutlineColourId, juce::Colours::transparentBlack);
        e.setJustification (juce::Justification::centredLeft);
    }

    juce::String initials (const juce::String& name)
    {
        return name.substring (0, 1).toUpperCase();
    }

    void sectionLabel (juce::Graphics& g, const juce::String& text, int x, int y, int w = 300)
    {
        // Satoshi, not Geist Mono: the mono subset has no č ć š ž đ
        g.setColour (palette::oak);
        g.setFont (fonts::bold (11.0f).withExtraKerningFactor (0.08f));
        g.drawText (text.toUpperCase(), x, y, w, 14, juce::Justification::centredLeft);
    }

    juce::String formatElapsed (juce::int64 ms)
    {
        const auto s = juce::jmax<juce::int64> (0, ms / 1000);
        const auto h = s / 3600, m = (s % 3600) / 60, sec = s % 60;
        auto two = [] (juce::int64 v) { return juce::String (v).paddedLeft ('0', 2); };
        return h > 0 ? juce::String (h) + ":" + two (m) + ":" + two (sec) : two (m) + ":" + two (sec);
    }
}

//==============================================================================
void UserRows::setRows (std::vector<SiteUser> r)
{
    rows = std::move (r);
    hover = -1;
    repaint();
}

void UserRows::paint (juce::Graphics& g)
{
    auto bounds = getLocalBounds().toFloat().reduced (0.5f);
    g.setColour (palette::panel);
    g.fillRoundedRectangle (bounds, 8.0f);
    g.setColour (palette::border);
    g.drawRoundedRectangle (bounds, 8.0f, 1.0f);

    if (rows.empty())
    {
        g.setColour (palette::muted);
        g.setFont (fonts::ui (13.5f));
        g.drawText (emptyText, juce::Rectangle<int> (14, 0, getWidth() - 28, rowHeight), juce::Justification::centredLeft);
        return;
    }
    for (int i = 0; i < (int) rows.size(); ++i)
    {
        auto r = juce::Rectangle<int> (1, i * rowHeight + 1, getWidth() - 2, rowHeight - 1);
        if (i == hover)
        {
            g.setColour (palette::hover);
            g.fillRoundedRectangle (r.toFloat().reduced (2.0f, 1.0f), 6.0f);
        }
        if (i > 0)
        {
            g.setColour (palette::border.withAlpha (0.6f));
            g.drawHorizontalLine (i * rowHeight, 12.0f, (float) getWidth() - 12.0f);
        }
        const auto& u = rows[(size_t) i];

        // initial in a circle (avatar stand-in)
        auto circle = juce::Rectangle<float> (12.0f, (float) r.getY() + (rowHeight - 22) * 0.5f, 22.0f, 22.0f);
        g.setColour (palette::card.brighter (0.15f));
        g.fillEllipse (circle);
        g.setColour (palette::text);
        g.setFont (fonts::bold (11.5f));
        g.drawText (initials (u.username), circle, juce::Justification::centred);

        g.setColour (palette::text);
        g.setFont (fonts::medium (14.0f));
        g.drawText (u.username, r.withTrimmedLeft (44).withTrimmedRight (140), juce::Justification::centredLeft);

        auto right = r.reduced (12, 0);
        if (i == hover)
        {
            g.setColour (palette::oak);
            g.setFont (fonts::medium (12.5f));
            g.drawText (actionText, right, juce::Justification::centredRight);
        }
        else if (statusFor)
        {
            const auto st = statusFor (u);
            g.setColour (st == T ("sluša") ? palette::oak : palette::faint);
            g.setFont (fonts::ui (12.5f));
            g.drawText (st, right, juce::Justification::centredRight);
        }
    }
}

void UserRows::mouseMove (const juce::MouseEvent& e)
{
    const int i = e.y / rowHeight;
    const int next = i < (int) rows.size() ? i : -1;
    if (next != hover)
    {
        hover = next;
        setMouseCursor (hover >= 0 ? juce::MouseCursor::PointingHandCursor : juce::MouseCursor::NormalCursor);
        repaint();
    }
}

void UserRows::mouseExit (const juce::MouseEvent&)
{
    hover = -1;
    repaint();
}

void UserRows::mouseUp (const juce::MouseEvent& e)
{
    const int i = e.y / rowHeight;
    if (i >= 0 && i < (int) rows.size() && onAction)
    {
        auto user = rows[(size_t) i]; // the callback may replace the rows
        onAction (user);
    }
}

//==============================================================================
void LevelMeter::push (float peakL, float peakR, double dt)
{
    const float peaks[2] { peakL, peakR };
    for (int ch = 0; ch < 2; ++ch)
    {
        const float db = juce::Decibels::gainToDecibels (peaks[ch], -60.0f);
        level[ch] = db > level[ch] ? db : juce::jmax (-60.0f, level[ch] - (float) (dt * 24.0)); // fall 24 dB/s
        holdAge[ch] += dt;
        if (db >= hold[ch] || holdAge[ch] > 1.5)
        {
            hold[ch] = juce::jmax (db, level[ch]);
            holdAge[ch] = db >= hold[ch] ? 0.0 : holdAge[ch];
            if (holdAge[ch] > 1.5)
                holdAge[ch] = 0.0;
        }
    }
    repaint();
}

void LevelMeter::paint (juce::Graphics& g)
{
    // two horizontal bars with a dB scale under them
    const int labelW = 18;
    const int barH = 10;
    const float x0 = (float) labelW, w = (float) (getWidth() - labelW - 2);
    auto toX = [&] (float db) { return x0 + w * juce::jlimit (0.0f, 1.0f, (db + 60.0f) / 60.0f); };

    const char* names[2] { "L", "D" };
    for (int ch = 0; ch < 2; ++ch)
    {
        const float y = 4.0f + ch * (barH + 10.0f);
        g.setColour (palette::muted);
        g.setFont (fonts::mono (11.0f));
        g.drawText (names[ch], 0, (int) y - 2, labelW, barH + 4, juce::Justification::centredLeft);

        auto track = juce::Rectangle<float> (x0, y, w, (float) barH);
        g.setColour (palette::card);
        g.fillRoundedRectangle (track, 3.0f);

        const float lx = toX (level[ch]);
        if (lx > x0)
        {
            auto bar = track.withRight (lx);
            // oak up to -6 dB, amber to -1, red above: tells you how hot the send is
            g.setColour (palette::oak);
            g.fillRoundedRectangle (bar.withRight (juce::jmin (lx, toX (-6.0f))), 3.0f);
            if (lx > toX (-6.0f))
            {
                g.setColour (palette::amber);
                g.fillRect (bar.withLeft (toX (-6.0f)).withRight (juce::jmin (lx, toX (-1.0f))));
            }
            if (lx > toX (-1.0f))
            {
                g.setColour (palette::red);
                g.fillRect (bar.withLeft (toX (-1.0f)));
            }
        }
        if (hold[ch] > -59.0f)
        {
            g.setColour (hold[ch] > -1.0f ? palette::red : palette::text);
            g.fillRect (toX (hold[ch]) - 1.0f, y, 2.0f, (float) barH);
        }
    }

    // scale
    const float sy = 4.0f + 2 * (barH + 10.0f) - 4.0f;
    g.setFont (fonts::mono (10.0f));
    for (int db : { -60, -48, -36, -24, -12, -6, 0 })
    {
        const float x = toX ((float) db);
        g.setColour (palette::border);
        g.fillRect (x - 0.5f, sy, 1.0f, 4.0f);
        g.setColour (palette::faint);
        const auto t = db == 0 ? juce::String ("0") : juce::String (db);
        g.drawText (t, (int) x - 16, (int) sy + 5, 32, 12, db == 0 ? juce::Justification::centredRight : juce::Justification::centred);
    }

    // numeric peak (hold), mono
    g.setFont (fonts::mono (12.0f));
    const float top = juce::jmax (hold[0], hold[1]);
    g.setColour (top > -1.0f ? palette::red : palette::muted);
    g.drawText (top <= -59.0f ? juce::String ("-inf dB") : juce::String (top, 1) + " dB",
                getWidth() - 90, (int) sy + 20, 90, 14, juce::Justification::centredRight);
}

//==============================================================================
void CommentList::setComments (std::vector<LiveStreamer::Comment> c)
{
    comments = std::move (c);
    repaint();
}

void CommentList::paint (juce::Graphics& g)
{
    auto bounds = getLocalBounds().toFloat().reduced (0.5f);
    g.setColour (palette::panel);
    g.fillRoundedRectangle (bounds, 8.0f);
    g.setColour (palette::border);
    g.drawRoundedRectangle (bounds, 8.0f, 1.0f);

    if (comments.empty())
    {
        g.setColour (palette::muted);
        g.setFont (fonts::ui (13.0f));
        g.drawFittedText (T ("Komentari slušalaca stižu ovde, uživo."), getLocalBounds().reduced (12, 10), juce::Justification::topLeft, 2);
        return;
    }
    int y = 8;
    for (auto& c : comments)
    {
        if (y > getHeight() - 36)
            break;
        g.setColour (palette::text);
        g.setFont (fonts::bold (12.5f));
        g.drawText (c.name, 12, y, getWidth() - 80, 16, juce::Justification::centredLeft);
        g.setColour (palette::faint);
        g.setFont (fonts::mono (11.0f));
        g.drawText (juce::Time (c.at).toString (false, true, false, true), getWidth() - 70, y, 58, 16, juce::Justification::centredRight);
        g.setColour (palette::muted);
        g.setFont (fonts::ui (13.0f));
        g.drawFittedText (c.text, 12, y + 17, getWidth() - 24, 18, juce::Justification::centredLeft, 1);
        y += 42;
    }
}

//==============================================================================
void RecentRow::setUsers (std::vector<SiteUser> u)
{
    users = std::move (u);
    hover = -1;
    repaint();
}

int RecentRow::hitTestUser (int x) const
{
    for (size_t i = 0; i < spans.size(); ++i)
        if (spans[i].contains (x))
            return (int) i;
    return -1;
}

void RecentRow::paint (juce::Graphics& g)
{
    spans.clear();
    g.setFont (fonts::ui (13.0f));
    g.setColour (palette::faint);
    const juce::String lead = "Nedavno:";
    int x = 0;
    g.drawText (lead, 0, 0, 70, getHeight(), juce::Justification::centredLeft);
    x = 62;
    auto font = fonts::medium (13.0f);
    for (size_t i = 0; i < users.size(); ++i)
    {
        const int w = juce::GlyphArrangement::getStringWidthInt (font, users[i].username) + 2;
        if (x + w > getWidth())
            break;
        g.setFont (font);
        g.setColour ((int) i == hover ? palette::text : palette::oak);
        g.drawText (users[i].username, x, 0, w, getHeight(), juce::Justification::centredLeft);
        if ((int) i == hover)
            g.fillRect (x, getHeight() - 3, w - 2, 1);
        spans.push_back ({ x, x + w });
        x += w + 14;
    }
}

void RecentRow::mouseMove (const juce::MouseEvent& e)
{
    const int h = hitTestUser (e.x);
    if (h != hover)
    {
        hover = h;
        setMouseCursor (h >= 0 ? juce::MouseCursor::PointingHandCursor : juce::MouseCursor::NormalCursor);
        repaint();
    }
}

void RecentRow::mouseExit (const juce::MouseEvent&)
{
    hover = -1;
    repaint();
}

void RecentRow::mouseUp (const juce::MouseEvent& e)
{
    const int h = hitTestUser (e.x);
    if (h >= 0 && onPick)
    {
        auto u = users[(size_t) h];
        onPick (u);
    }
}

//==============================================================================
LeFlowLiveEditor::LeFlowLiveEditor (LeFlowLiveProcessor& p)
    : AudioProcessorEditor (&p), processor (p)
{
    setLookAndFeel (&lnf);
    logo = juce::ImageCache::getFromMemory (BinaryData::logowhite_png, BinaryData::logowhite_pngSize);

    // header
    styleLabel (accountLabel, fonts::medium (14.0f), palette::text, juce::Justification::centredRight);
    styleLabel (licenseLabel, fonts::ui (12.5f), palette::muted, juce::Justification::centredRight);
    FlowlineLookAndFeel::setVariant (logoutButton, "ghost");
    logoutButton.onClick = [this] { doLogout ({}); };

    // sign-in screen
    styleLabel (loginIntro, fonts::ui (15.0f), palette::muted, juce::Justification::centred);
    loginIntro.setText (T ("Miks uživo, samo za vaše klijente. Prijavite se nalogom sa sajta studioleflow.com."), juce::dontSendNotification);
    styleLabel (userCaption, fonts::medium (13.0f), palette::muted);
    userCaption.setText (T ("Email ili korisničko ime"), juce::dontSendNotification);
    styleLabel (passCaption, fonts::medium (13.0f), palette::muted);
    passCaption.setText ("Lozinka", juce::dontSendNotification);
    styleLabel (loginMessage, fonts::ui (13.5f), palette::red, juce::Justification::centred);
    styleEditor (userEditor);
    styleEditor (passEditor);
    passEditor.setPasswordCharacter ((juce::juce_wchar) 0x2022);
    userEditor.setText (processor.getAccount().me.username, false);
    userEditor.onReturnKey = [this] { passEditor.grabKeyboardFocus(); };
    passEditor.onReturnKey = [this] { doLogin(); };
    FlowlineLookAndFeel::setVariant (loginButton, "primary");
    loginButton.onClick = [this] { doLogin(); };
    registerLink.setButtonText ("Nemate nalog? Napravite ga na sajtu");
    registerLink.setURL (juce::URL (processor.getAccount().server + "/registracija"));
    registerLink.setFont (fonts::medium (13.5f), false, juce::Justification::centred);

    // stream
    styleLabel (statusLabel, fonts::bold (18.0f), palette::text);
    styleLabel (timerLabel, fonts::mono (16.0f), palette::muted, juce::Justification::centredRight);
    styleLabel (messageLabel, fonts::ui (13.0f), palette::muted);
    styleLabel (linkLabel, fonts::mono (13.0f), palette::oak);
    FlowlineLookAndFeel::setVariant (startButton, "primary");
    FlowlineLookAndFeel::setVariant (stopButton, "secondary");
    FlowlineLookAndFeel::setVariant (copyButton, "secondary");
    muteToggle.setButtonText (T ("Utišaj za slušaoce"));
    muteToggle.setTooltip (T ("Slušaoci privremeno ne čuju ništa, prenos ostaje otvoren. U studiju se ništa ne menja."));

    startButton.onClick = [this]
    {
        auto& acc = processor.getAccount();
        processor.pushAllowedToStreamer();
        processor.getStreamer().start (acc.server, acc.token);
        lastHandledError.clear();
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
            copiedTicks = 45; // "Kopirano" for 1.5 s
            refresh();
        }
    };
    muteToggle.setToggleState (processor.getStreamer().isMutedForListeners(), juce::dontSendNotification);
    muteToggle.onClick = [this] { processor.getStreamer().setMutedForListeners (muteToggle.getToggleState()); refresh(); };

    // listeners
    styleLabel (listenersCountLabel, fonts::mono (11.5f), palette::muted, juce::Justification::centredRight);
    styleLabel (hintLabel, fonts::ui (12.0f), palette::faint, juce::Justification::topLeft);
    hintLabel.setText (T ("Izabrani dobijaju obaveštenje na sajtu sa linkom. Slušaju samo oni, prijavljeni na svoj nalog."),
                       juce::dontSendNotification);
    styleEditor (searchEditor);
    searchEditor.setTextToShowWhenEmpty (T ("Pronađite klijenta po imenu sa sajta"), palette::faint);
    searchEditor.onTextChange = [this]
    {
        ++searchSeq;
        searchAnswered = false;
        searchDueAt = juce::Time::currentTimeMillis() + 300; // wait until typing pauses
        if (searchEditor.getText().trim().length() < 2)
            searchResults.clear();
        updateRowLists();
    };
    searchEditor.onEscapeKey = [this] { searchEditor.clear(); };
    searchEditor.onReturnKey = [this]
    {
        if (! resultRows.getRows().empty())
            addListener (resultRows.getRows().front());
    };

    recentRow.onPick = [this] (const SiteUser& u) { addListener (u); };
    resultRows.actionText = "Dodaj";
    resultRows.emptyText = "Nema korisnika sa tim imenom";
    resultRows.onAction = [this] (const SiteUser& u) { addListener (u); };
    allowedRows.actionText = "Ukloni";
    allowedRows.emptyText = T ("Još niko. Dodajte klijenta iznad.");
    allowedRows.onAction = [this] (const SiteUser& u) { removeListener (u); };
    allowedRows.statusFor = [this] (const SiteUser& u)
    {
        return processor.getStreamer().getListenerNames().contains (u.username) ? T ("sluša")
               : processor.getStreamer().isActive() ? T ("pozvan") : T ("izabran");
    };

    // right column
    for (auto* b : { &quality128, &quality192, &quality256, &quality320 })
    {
        FlowlineLookAndFeel::setVariant (*b, "segment");
        b->setClickingTogglesState (false);
    }
    quality128.onClick = [this] { setQuality (128000); };
    quality192.onClick = [this] { setQuality (192000); };
    quality256.onClick = [this] { setQuality (256000); };
    quality320.onClick = [this] { setQuality (320000); };
    styleLabel (qualityHint, fonts::ui (12.0f), palette::faint, juce::Justification::topLeft);
    qualityHint.setText (T ("kb/s po slušaocu. Sporiji internet u studiju: izaberite manje. Menja se i tokom prenosa."),
                         juce::dontSendNotification);

    styleEditor (noteEditor);
    noteEditor.setFont (fonts::ui (14.0f));
    noteEditor.setTextToShowWhenEmpty (T ("Npr. sad ide verzija B"), palette::faint);
    noteEditor.setInputRestrictions (200);
    noteEditor.onReturnKey = [this] { noteButton.triggerClick(); };
    noteButton.setButtonText (T ("Pošalji"));
    FlowlineLookAndFeel::setVariant (noteButton, "secondary");
    FlowlineLookAndFeel::setVariant (noteClear, "ghost");
    noteButton.onClick = [this]
    {
        if (noteEditor.getText().trim().isEmpty())
            return;
        processor.getStreamer().setNote (noteEditor.getText());
        noteEditor.clear();
        refresh();
    };
    noteClear.onClick = [this] { processor.getStreamer().setNote ({}); refresh(); };
    styleLabel (noteCurrent, fonts::ui (12.5f), palette::muted);
    styleLabel (commentsCountLabel, fonts::mono (11.5f), palette::muted, juce::Justification::centredRight);

    for (auto* c : std::initializer_list<juce::Component*> {
             &accountLabel, &licenseLabel, &logoutButton,
             &loginIntro, &userCaption, &passCaption, &userEditor, &passEditor, &loginButton, &loginMessage, &registerLink,
             &statusLabel, &timerLabel, &messageLabel, &linkLabel, &startButton, &stopButton, &copyButton, &muteToggle,
             &listenersCountLabel, &searchEditor, &recentRow, &allowedRows, &hintLabel,
             &meter, &quality128, &quality192, &quality256, &quality320, &qualityHint,
             &noteEditor, &noteButton, &noteClear, &noteCurrent, &commentsCountLabel, &commentList,
             &resultRows })
        addChildComponent (c);

    setSize (W, H);
    showScreen();
    if (loggedIn())
        fetchAccount(); // licence may have changed since last time
    startTimerHz (30);
}

LeFlowLiveEditor::~LeFlowLiveEditor()
{
    setLookAndFeel (nullptr);
}

bool LeFlowLiveEditor::loggedIn() const
{
    return processor.getAccount().token.isNotEmpty();
}

void LeFlowLiveEditor::showScreen()
{
    const bool in = loggedIn();
    for (auto* c : std::initializer_list<juce::Component*> { &loginIntro, &userCaption, &passCaption, &userEditor,
                                                            &passEditor, &loginButton, &loginMessage, &registerLink })
        c->setVisible (! in);
    for (auto* c : std::initializer_list<juce::Component*> {
             &accountLabel, &licenseLabel, &logoutButton, &statusLabel, &timerLabel, &messageLabel, &linkLabel,
             &startButton, &stopButton, &copyButton, &muteToggle, &listenersCountLabel, &searchEditor, &allowedRows,
             &hintLabel, &meter, &quality128, &quality192, &quality256, &quality320, &qualityHint, &noteEditor,
             &noteButton, &commentsCountLabel, &commentList })
        c->setVisible (in);
    updateRowLists();
    refresh();
    repaint();
}

void LeFlowLiveEditor::setQuality (int bps)
{
    processor.saveBitrate (bps);
    refresh();
}

//==============================================================================
void LeFlowLiveEditor::doLogin()
{
    if (loginBusy)
        return;
    const auto user = userEditor.getText().trim();
    const auto pass = passEditor.getText();
    if (user.isEmpty() || pass.isEmpty())
    {
        loginMessage.setText (T ("Unesite email ili korisničko ime i lozinku."), juce::dontSendNotification);
        return;
    }
    loginBusy = true;
    loginButton.setEnabled (false);
    loginButton.setButtonText ("Prijavljivanje...");
    loginMessage.setText ({}, juce::dontSendNotification);

    const auto server = processor.getAccount().server;
    juce::Component::SafePointer<LeFlowLiveEditor> safe (this);
    juce::Thread::launch ([safe, server, user, pass]
    {
        auto login = SiteApi::login (server, user, pass);
        SiteApi::Response me;
        juce::String token;
        if (login.ok())
        {
            token = login.json["token"].toString();
            me = SiteApi::me (server, token);
        }
        juce::MessageManager::callAsync ([safe, login, me, token]
        {
            if (safe == nullptr)
                return;
            auto& ed = *safe;
            ed.loginBusy = false;
            ed.loginButton.setEnabled (true);
            ed.loginButton.setButtonText ("Prijavi se");
            if (! login.ok() || token.isEmpty())
            {
                ed.loginMessage.setText (login.errorText(), juce::dontSendNotification);
                return;
            }
            if (! me.ok())
            {
                ed.loginMessage.setText (me.errorText(), juce::dontSendNotification); // e.g. email not verified yet
                return;
            }
            auto& acc = ed.processor.getAccount();
            acc.token = token;
            acc.me.id = (int) me.json["id"];
            acc.me.username = me.json["username"].toString();
            acc.license = SiteApi::parseLicense (me.json);
            acc.licenseKnown = true;
            ed.processor.saveLogin();
            ed.passEditor.clear();
            ed.nextAccountCheck = juce::Time::currentTimeMillis() + 10 * 60 * 1000;
            ed.showScreen();
        });
    });
}

void LeFlowLiveEditor::doLogout (const juce::String& reason)
{
    processor.clearLogin();
    searchEditor.clear();
    searchResults.clear();
    userEditor.setText ({}, false);
    loginMessage.setText (reason, juce::dontSendNotification);
    showScreen();
}

void LeFlowLiveEditor::fetchAccount()
{
    auto& acc = processor.getAccount();
    nextAccountCheck = juce::Time::currentTimeMillis() + 10 * 60 * 1000;
    const auto server = acc.server;
    const auto token = acc.token;
    juce::Component::SafePointer<LeFlowLiveEditor> safe (this);
    juce::Thread::launch ([safe, server, token]
    {
        auto me = SiteApi::me (server, token);
        juce::MessageManager::callAsync ([safe, me, token]
        {
            if (safe == nullptr)
                return;
            auto& ed = *safe;
            auto& acc = ed.processor.getAccount();
            if (acc.token != token)
                return; // logged out / in again meanwhile
            if (me.reached && me.status == 401)
            {
                ed.doLogout ("Prijava je istekla. Prijavite se ponovo.");
                return;
            }
            if (! me.ok())
                return; // offline: keep the last known state, retry later
            acc.me.id = (int) me.json["id"];
            acc.me.username = me.json["username"].toString();
            acc.license = SiteApi::parseLicense (me.json);
            acc.licenseKnown = true;
            ed.refresh();
        });
    });
}

void LeFlowLiveEditor::runSearch()
{
    const auto q = searchEditor.getText().trim();
    if (q.length() < 2)
        return;
    const int seq = searchSeq;
    auto& acc = processor.getAccount();
    const auto server = acc.server;
    const auto token = acc.token;
    juce::Component::SafePointer<LeFlowLiveEditor> safe (this);
    juce::Thread::launch ([safe, server, token, q, seq]
    {
        auto r = SiteApi::searchUsers (server, token, q);
        juce::MessageManager::callAsync ([safe, r, seq]
        {
            if (safe == nullptr || safe->searchSeq != seq)
                return; // the text changed meanwhile
            auto& ed = *safe;
            ed.searchResults.clear();
            if (r.ok())
                if (auto* list = r.json.getArray())
                    for (auto& u : *list)
                        ed.searchResults.push_back ({ (int) u["id"], u["username"].toString() });
            if (! r.ok())
                ed.messageLabel.setText (r.errorText(), juce::dontSendNotification);
            ed.searchAnswered = true;
            ed.updateRowLists();
        });
    });
}

void LeFlowLiveEditor::addListener (const SiteUser& u)
{
    auto& allowed = processor.getAllowed();
    for (auto& a : allowed)
        if (a.id == u.id)
            return;
    allowed.push_back (u);
    processor.rememberRecent (u);
    processor.pushAllowedToStreamer(); // live: they get the invite right away
    searchEditor.clear();
    searchResults.clear();
    updateRowLists();
}

void LeFlowLiveEditor::removeListener (const SiteUser& u)
{
    auto& allowed = processor.getAllowed();
    allowed.erase (std::remove_if (allowed.begin(), allowed.end(), [&] (const SiteUser& a) { return a.id == u.id; }), allowed.end());
    processor.pushAllowedToStreamer(); // live: they are cut off right away
    updateRowLists();
}

void LeFlowLiveEditor::updateRowLists()
{
    const auto isChosen = [this] (int id)
    {
        for (auto& a : processor.getAllowed())
            if (a.id == id)
                return true;
        return false;
    };

    std::vector<SiteUser> results;
    for (auto& r : searchResults)
        if (! isChosen (r.id) && (int) results.size() < maxResultRows)
            results.push_back (r);
    resultRows.setRows (results);
    const bool typing = searchEditor.getText().trim().length() >= 2;
    const bool show = loggedIn() && typing && (! results.empty() || searchAnswered);
    resultRows.setVisible (show);
    const int rows = juce::jmax (1, (int) results.size());
    resultRows.setBounds (searchEditor.getX(), searchEditor.getBottom() + 4, searchEditor.getWidth(), rows * UserRows::rowHeight + 1);
    resultRows.toFront (false);

    std::vector<SiteUser> recent;
    for (auto& r : processor.getRecent())
        if (! isChosen (r.id))
            recent.push_back (r);
    recentRow.setUsers (recent);
    recentRow.setVisible (loggedIn() && ! typing && ! recent.empty());

    allowedRows.setRows (processor.getAllowed());
}

//==============================================================================
void LeFlowLiveEditor::timerCallback()
{
    // meter every tick (30 Hz): a real value, the send level
    meter.push (processor.takePeak (0), processor.takePeak (1), 1.0 / 30.0);

    if (copiedTicks > 0)
        --copiedTicks;
    if (++tick % 3 != 0)
        return; // the rest at 10 Hz

    if (searchDueAt != 0 && juce::Time::currentTimeMillis() >= searchDueAt)
    {
        searchDueAt = 0;
        runSearch();
    }
    if (loggedIn() && nextAccountCheck != 0 && juce::Time::currentTimeMillis() >= nextAccountCheck)
        fetchAccount();

    // the server refused the stream: expired login -> sign in again; licence -> re-read it
    auto& s = processor.getStreamer();
    if (s.getState() == LiveStreamer::State::Error)
    {
        const auto code = s.getErrorCode();
        if (code != lastHandledError)
        {
            lastHandledError = code;
            if (code == "login")
            {
                doLogout ("Prijava je istekla. Prijavite se ponovo.");
                return;
            }
            if (code == "license")
                fetchAccount();
        }
    }
    refresh();
}

void LeFlowLiveEditor::refresh()
{
    if (! loggedIn())
        return;
    auto& acc = processor.getAccount();
    auto& s = processor.getStreamer();
    const auto state = s.getState();

    accountLabel.setText (acc.me.username, juce::dontSendNotification);
    if (acc.licenseKnown)
    {
        licenseLabel.setText (SiteApi::describeLicense (acc.license), juce::dontSendNotification);
        licenseLabel.setColour (juce::Label::textColourId, acc.license.active ? (acc.license.daysLeft <= 7 ? palette::amber : palette::green)
                                                                               : palette::red);
    }
    else
    {
        licenseLabel.setText (T ("Proveravam licencu..."), juce::dontSendNotification);
        licenseLabel.setColour (juce::Label::textColourId, palette::muted);
    }

    juce::String label;
    switch (state)
    {
        case LiveStreamer::State::Off:          label = "Prenos nije pokrenut"; statusLevel = 0; statusColour = palette::muted; break;
        case LiveStreamer::State::Connecting:   label = "Povezivanje";         statusLevel = 1; statusColour = palette::amber; break;
        case LiveStreamer::State::Live:         label = s.isMutedForListeners() ? T ("Uživo, utišano") : T ("Uživo");
                                                statusLevel = 3; statusColour = palette::oak; break;
        case LiveStreamer::State::Reconnecting: label = "Veza prekinuta, ponovo se povezujem"; statusLevel = 1; statusColour = palette::amber; break;
        case LiveStreamer::State::Error:        label = T ("Greška"); statusLevel = 3; statusColour = palette::red; break;
    }
    statusLabel.setText (label, juce::dontSendNotification);
    statusLabel.setColour (juce::Label::textColourId, state == LiveStreamer::State::Live ? palette::oak
                                                      : state == LiveStreamer::State::Error ? palette::red : palette::text);
    const auto since = s.getLiveSinceMs();
    timerLabel.setText (s.isActive() && since > 0 ? formatElapsed (juce::Time::currentTimeMillis() - since) : juce::String(),
                        juce::dontSendNotification);

    auto msg = s.getMessage();
    if (msg.isEmpty() && s.isActive() && s.isMutedForListeners())
        msg = T ("Slušaoci trenutno ne čuju ništa. U studiju se ništa ne menja.");
    if (msg.isEmpty() && ! s.isActive() && ! (acc.licenseKnown && acc.license.active) && acc.licenseKnown)
        msg = T ("Za prenos je potrebna važeća licenca.");
    messageLabel.setText (msg, juce::dontSendNotification);

    const auto link = s.getLink();
    linkLabel.setText (link.isNotEmpty() ? link.fromFirstOccurrenceOf ("://", false, false) : T ("Link se pojavljuje kad pokrenete prenos"),
                       juce::dontSendNotification);
    linkLabel.setFont (link.isNotEmpty() ? fonts::mono (13.0f) : fonts::ui (13.5f));
    linkLabel.setColour (juce::Label::textColourId, link.isNotEmpty() ? palette::oak : palette::faint);

    startButton.setEnabled (! s.isActive() && acc.licenseKnown && acc.license.active);
    stopButton.setEnabled (s.isActive());
    copyButton.setEnabled (link.isNotEmpty() && s.isActive());
    copyButton.setButtonText (copiedTicks > 0 ? "Kopirano" : "Kopiraj");

    // listeners
    const int allowedCount = (int) processor.getAllowed().size();
    const int listening = s.getListenerCount();
    listenersCountLabel.setText (s.isActive() ? juce::String (listening) + " / " + juce::String (allowedCount) + T (" sluša")
                                              : juce::String (allowedCount) + T (" izabrano"),
                                 juce::dontSendNotification);
    allowedRows.repaint();

    // quality
    const int br = s.getBitrate();
    quality128.setToggleState (br == 128000, juce::dontSendNotification);
    quality192.setToggleState (br == 192000, juce::dontSendNotification);
    quality256.setToggleState (br == 256000, juce::dontSendNotification);
    quality320.setToggleState (br == 320000, juce::dontSendNotification);

    // note
    const auto note = s.getNote();
    noteCurrent.setText (note.isNotEmpty() ? T ("Na ekranu: ") + note : juce::String(), juce::dontSendNotification);
    noteCurrent.setVisible (note.isNotEmpty());
    noteClear.setVisible (note.isNotEmpty());

    // comments
    const auto comments = s.getComments();
    const bool fresh = ! comments.empty() && juce::Time::currentTimeMillis() - comments.front().at < 60000;
    commentsCountLabel.setText (juce::String ((int) comments.size()), juce::dontSendNotification);
    commentsCountLabel.setColour (juce::Label::textColourId, fresh ? palette::oak : palette::faint);
    commentList.setComments (comments);

    repaint (0, 0, colSplit, 180);
}

void LeFlowLiveEditor::paint (juce::Graphics& g)
{
    g.fillAll (palette::bg);

    if (! loggedIn())
    {
        // centered sign-in card
        const int cx = W / 2;
        if (logo.isValid())
        {
            const int lh = 44, lw = logo.getWidth() * lh / logo.getHeight();
            g.drawImage (logo, cx - lw / 2, 78, lw, lh, 0, 0, logo.getWidth(), logo.getHeight());
        }
        g.setColour (palette::text);
        g.setFont (fonts::display (36.0f));
        g.drawText ("Flowline", 0, 132, W, 44, juce::Justification::centred);
        g.setColour (palette::oak);
        g.fillRect (cx - 18, 184, 36, 2);
        return;
    }

    // header
    if (logo.isValid())
    {
        const int lh = 24, lw = logo.getWidth() * lh / logo.getHeight();
        g.drawImage (logo, pad, 24, lw, lh, 0, 0, logo.getWidth(), logo.getHeight());
    }
    g.setColour (palette::text);
    g.setFont (fonts::display (24.0f));
    g.drawText ("Flowline", pad + 42, 20, 200, 32, juce::Justification::centredLeft);

    // avatar circle with the initial
    auto avatar = juce::Rectangle<float> ((float) (W - pad - 74 - 12 - 34), 19.0f, 34.0f, 34.0f);
    g.setColour (palette::oak);
    g.fillEllipse (avatar);
    g.setColour (palette::bg);
    g.setFont (fonts::bold (15.0f));
    g.drawText (initials (processor.getAccount().me.username), avatar, juce::Justification::centred);

    g.setColour (palette::border);
    g.drawHorizontalLine (72, 0.0f, (float) W);
    g.drawVerticalLine (colSplit, 72.0f, (float) H);

    // left column
    sectionLabel (g, "Prenos", pad, 92);
    const int baseY = 132;
    const int heights[] = { 6, 10, 15 };
    for (int i = 0; i < 3; ++i)
    {
        g.setColour (statusColour.withAlpha (i < statusLevel ? 1.0f : 0.22f));
        g.fillRect ((float) (pad + i * 6), (float) (baseY - heights[i]), 4.0f, (float) heights[i]);
    }
    // link box
    auto linkBox = juce::Rectangle<float> ((float) pad, 166.0f, (float) leftW, 46.0f);
    g.setColour (palette::panel);
    g.fillRoundedRectangle (linkBox, 8.0f);
    g.setColour (palette::border);
    g.drawRoundedRectangle (linkBox.reduced (0.5f), 8.0f, 1.0f);

    g.setColour (palette::border);
    g.drawHorizontalLine (330, (float) pad, (float) (colSplit - 12));
    sectionLabel (g, T ("Ko sme da sluša"), pad, 346);

    // right column
    sectionLabel (g, T ("Izlaz ka slušaocima"), rightX, 92);
    g.setColour (palette::border);
    g.drawHorizontalLine (194, (float) rightX, (float) (W - pad));
    sectionLabel (g, "Kvalitet", rightX, 210);
    g.setColour (palette::border);
    g.drawHorizontalLine (320, (float) rightX, (float) (W - pad));
    sectionLabel (g, T ("Poruka slušaocima"), rightX, 336);
    g.setColour (palette::border);
    g.drawHorizontalLine (440, (float) rightX, (float) (W - pad));
    sectionLabel (g, "Komentari", rightX, 456);
}

void LeFlowLiveEditor::resized()
{
    // sign-in screen (centered column)
    const int cw = 380, cx = (W - cw) / 2;
    loginIntro.setBounds (cx - 30, 196, cw + 60, 40);
    userCaption.setBounds (cx, 256, cw, 18);
    userEditor.setBounds (cx, 278, cw, 44);
    passCaption.setBounds (cx, 334, cw, 18);
    passEditor.setBounds (cx, 356, cw, 44);
    loginButton.setBounds (cx, 420, cw, 46);
    loginMessage.setBounds (cx - 30, 476, cw + 60, 22);
    registerLink.setBounds (cx, 508, cw, 24);

    // header
    logoutButton.setBounds (W - pad - 74, 21, 74, 30);
    accountLabel.setBounds (W - pad - 74 - 12 - 34 - 12 - 320, 18, 320, 20);
    licenseLabel.setBounds (W - pad - 74 - 12 - 34 - 12 - 320, 37, 320, 18);

    // left: stream
    statusLabel.setBounds (pad + 26, 112, 260, 24);
    timerLabel.setBounds (colSplit - 12 - 140, 112, 140, 24);
    messageLabel.setBounds (pad, 140, leftW, 18);
    linkLabel.setBounds (pad + 14, 166, leftW - 14 - 104, 46);
    copyButton.setBounds (pad + leftW - 96 - 7, 173, 96, 32);
    startButton.setBounds (pad, 228, 210, 44);
    stopButton.setBounds (pad + 220, 228, 120, 44);
    muteToggle.setBounds (pad, 286, 300, 28);

    // left: listeners
    listenersCountLabel.setBounds (colSplit - 12 - 160, 342, 160, 20);
    searchEditor.setBounds (pad, 370, leftW, 40);
    recentRow.setBounds (pad + 2, 416, leftW - 2, 22);
    allowedRows.setBounds (pad, 444, leftW, allowedVisibleRows * UserRows::rowHeight + 1);
    hintLabel.setBounds (pad, 444 + allowedVisibleRows * UserRows::rowHeight + 10, leftW, 30);

    // right
    meter.setBounds (rightX, 114, rightW, 70);
    const int segW = (rightW - 3 * 6) / 4;
    int x = rightX;
    for (auto* b : { &quality128, &quality192, &quality256, &quality320 })
    {
        b->setBounds (x, 232, segW, 32);
        x += segW + 6;
    }
    qualityHint.setBounds (rightX, 272, rightW, 40);
    noteEditor.setBounds (rightX, 358, rightW - 86, 38);
    noteButton.setBounds (W - pad - 78, 358, 78, 38);
    noteCurrent.setBounds (rightX, 404, rightW - 70, 26);
    noteClear.setBounds (W - pad - 64, 404, 64, 26);
    commentsCountLabel.setBounds (W - pad - 120, 452, 120, 20);
    commentList.setBounds (rightX, 478, rightW, H - 478 - pad);

    updateRowLists();
}
