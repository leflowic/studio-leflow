#include "PluginEditor.h"
#include "BinaryData.h"


namespace
{
    constexpr int W = 780;
    constexpr int H = 640;
    constexpr int footerY = H - 28;          // the technical strip along the bottom
    constexpr int pad = 24;
    constexpr int colSplit = 476;            // left | right column divider
    constexpr int leftW = colSplit - pad - 12;
    constexpr int rightX = colSplit + 12;
    constexpr int rightW = W - pad - rightX;
    constexpr int maxResultRows = 4;
    constexpr int allowedVisibleRows = 4;
    constexpr int headerRight = W - pad - 84 - 4 - 72 - 12; // right edge of the avatar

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

    /** Capitals, also for č ć š ž đ: String::toUpperCase leaves them small on Windows. */
    juce::String upper (const juce::String& text)
    {
        juce::String out;
        for (auto c : text)
        {
            switch (c)
            {
                case 0x010D: c = 0x010C; break;   // č
                case 0x0107: c = 0x0106; break;   // ć
                case 0x0161: c = 0x0160; break;   // š
                case 0x017E: c = 0x017D; break;   // ž
                case 0x0111: c = 0x0110; break;   // đ
                default: c = juce::CharacterFunctions::toUpperCase (c); break;
            }
            out << juce::String::charToString (c);
        }
        return out;
    }

    juce::String initials (const juce::String& name)
    {
        return upper (name.substring (0, 1));
    }

    void sectionLabel (juce::Graphics& g, const char* index, const juce::String& text, int x, int y, int w = 300)
    {
        // the site's editorial index: "01" in Geist Mono, oak; the label itself in Satoshi
        // (the mono subset has no č ć š ž đ)
        g.setColour (palette::oak);
        g.setFont (fonts::mono (11.0f));
        g.drawText (index, x, y, 22, 14, juce::Justification::centredLeft);
        g.setColour (palette::muted);
        g.setFont (fonts::bold (11.0f).withExtraKerningFactor (0.08f));
        g.drawText (upper (text), x + 24, y, w, 14, juce::Justification::centredLeft);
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
    FlowlineLookAndFeel::sheen (g, bounds, 8.0f);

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
            g.setColour (st.startsWith (tr ("listening", "sluša")) ? palette::oak : palette::faint);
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
    // two segmented bars (1 dB a segment, like a hardware meter), a dB scale, then the numbers
    const int labelW = 18;
    const float barH = 8.0f;
    const float x0 = (float) labelW, w = (float) (getWidth() - labelW - 2);
    auto toX = [&] (float db) { return x0 + w * juce::jlimit (0.0f, 1.0f, (db + 60.0f) / 60.0f); };
    auto colourFor = [] (float db) { return db > -1.0f ? palette::red : db > -6.0f ? palette::amber : palette::oak; };

    const juce::String names[2] { "L", tr ("R", "D") }; // D = desno
    for (int ch = 0; ch < 2; ++ch)
    {
        const float y = 4.0f + ch * (barH + 6.0f);
        g.setColour (palette::muted);
        g.setFont (fonts::mono (11.0f));
        g.drawText (names[ch], 0, (int) y - 3, labelW, (int) barH + 6, juce::Justification::centredLeft);

        auto track = juce::Rectangle<float> (x0, y, w, barH);
        g.setColour (palette::bg.darker (0.25f));
        g.fillRoundedRectangle (track, 2.0f);

        // one segment per dB, a 1 px gap between: lit up to the level, the colour of its zone
        for (int db = -60; db < 0; ++db)
        {
            const float sx = toX ((float) db), ex = toX ((float) db + 1.0f) - 1.0f;
            if (level[ch] <= (float) db)
                break; // unlit: just the dark track
            g.setColour (colourFor ((float) db + 0.5f));
            g.fillRect (juce::Rectangle<float> (sx, y + 1.0f, juce::jmax (0.5f, ex - sx), barH - 2.0f));
        }
        if (hold[ch] > -59.0f)
        {
            g.setColour (hold[ch] > -1.0f ? palette::red : palette::text);
            g.fillRect (toX (hold[ch]) - 1.0f, y - 1.0f, 2.0f, barH + 2.0f);
        }
    }

    // scale
    const float sy = 4.0f + 2 * (barH + 6.0f) + 1.0f;
    g.setFont (fonts::mono (10.0f));
    for (int db : { -60, -48, -36, -24, -18, -12, -6, -3, 0 })
    {
        const float x = toX ((float) db);
        g.setColour (palette::border);
        g.fillRect (x - 0.5f, sy, 1.0f, 3.0f);
        if (db == -18 || db == -3)
            continue; // ticks only: the labels would touch
        g.setColour (palette::faint);
        const auto t = juce::String (db);
        if (db == 0)
            g.drawText (t, (int) x - 32, (int) sy + 4, 32, 12, juce::Justification::centredRight);
        else if (db == -60)
            g.drawText (t, (int) x, (int) sy + 4, 32, 12, juce::Justification::centredLeft);
        else
            g.drawText (t, (int) x - 16, (int) sy + 4, 32, 12, juce::Justification::centred);
    }

    // readouts: peak (held) and momentary loudness, mono, label small and faint
    const int ry = (int) sy + 24;
    const float top = juce::jmax (hold[0], hold[1]);
    auto readout = [&] (int x, int width, const juce::String& label, const juce::String& value, juce::Colour c, juce::Justification j)
    {
        g.setFont (fonts::mono (10.0f));
        g.setColour (palette::faint);
        const int lw = juce::GlyphArrangement::getStringWidthInt (fonts::mono (10.0f), label) + 8;
        g.setFont (fonts::mono (14.0f));
        const int vw = juce::GlyphArrangement::getStringWidthInt (fonts::mono (14.0f), value);
        const int start = j == juce::Justification::centredRight ? x + width - lw - vw : x;
        g.setFont (fonts::mono (10.0f));
        g.setColour (palette::faint);
        g.drawText (label, start, ry, lw, 20, juce::Justification::centredLeft);
        g.setFont (fonts::mono (14.0f));
        g.setColour (c);
        g.drawText (value, start + lw, ry, vw + 2, 20, juce::Justification::centredLeft);
    };
    readout (labelW, getWidth() / 2, "PEAK", top <= -59.0f ? juce::String ("-inf") : juce::String (top, 1),
             top > -1.0f ? palette::red : palette::text, juce::Justification::centredLeft);
    readout (getWidth() / 2, getWidth() / 2, "LUFS M", loudness <= -70.0f ? juce::String ("-inf") : juce::String (loudness, 1),
             palette::text, juce::Justification::centredRight);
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
        g.drawFittedText (tr ("Comments from listeners show up here, live.", "Komentari slušalaca stižu ovde, uživo."), getLocalBounds().reduced (12, 10), juce::Justification::topLeft, 2);
        return;
    }
    int y = 8;
    const int textW = getWidth() - 24;
    const auto body = fonts::ui (13.0f);
    for (size_t i = 0; i < comments.size(); ++i)
    {
        const auto& c = comments[i];
        // as many lines as the comment needs, at most three
        juce::GlyphArrangement shape;
        shape.addJustifiedText (body, c.text, 0.0f, 0.0f, (float) textW, juce::Justification::left);
        int lines = 1;
        for (int k = 1; k < shape.getNumGlyphs(); ++k)
            lines += shape.getGlyph (k).getBaselineY() > shape.getGlyph (k - 1).getBaselineY() + 1.0f ? 1 : 0;
        lines = juce::jlimit (1, 3, lines);
        const int h = 17 + lines * 17;
        if (y + h > getHeight() - 6)
            break;
        if (i > 0)
        {
            g.setColour (palette::border.withAlpha (0.6f));
            g.drawHorizontalLine (y - 6, 12.0f, (float) getWidth() - 12.0f);
        }
        g.setColour (palette::text);
        g.setFont (fonts::bold (12.5f));
        g.drawText (c.name, 12, y, getWidth() - 80, 16, juce::Justification::centredLeft);
        g.setColour (palette::faint);
        g.setFont (fonts::mono (11.0f));
        g.drawText (juce::Time (c.at).toString (false, true, false, true), getWidth() - 70, y, 58, 16, juce::Justification::centredRight);
        g.setColour (palette::muted);
        g.setFont (body);
        g.drawFittedText (c.text, 12, y + 17, textW, lines * 17, juce::Justification::topLeft, lines, 1.0f);
        y += h + 12;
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
    const auto leadFont = highlight ? fonts::medium (13.0f) : fonts::ui (13.0f);
    g.setFont (leadFont);
    g.setColour (highlight ? palette::oak : palette::faint);
    const int leadW = juce::GlyphArrangement::getStringWidthInt (leadFont, lead) + 2;
    g.drawText (lead, 0, 0, leadW, getHeight(), juce::Justification::centredLeft);
    int x = leadW + 8;
    auto font = fonts::medium (13.0f);
    for (size_t i = 0; i < users.size(); ++i)
    {
        const int w = juce::GlyphArrangement::getStringWidthInt (font, users[i].username) + 2;
        if (x + w > getWidth())
            break;
        g.setFont (font);
        g.setColour ((int) i == hover ? palette::text : highlight ? palette::text : palette::oak);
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
FlowlineView::FlowlineView (LeFlowLiveProcessor& p)
    : processor (p)
{
    setLookAndFeel (&lnf);
    logo = juce::ImageCache::getFromMemory (BinaryData::logowhite_png, BinaryData::logowhite_pngSize);

    // header
    styleLabel (accountLabel, fonts::medium (14.0f), palette::text, juce::Justification::centredRight);
    styleLabel (licenseLabel, fonts::ui (12.5f), palette::muted, juce::Justification::centredRight);
    FlowlineLookAndFeel::setVariant (logoutButton, "ghost");
    logoutButton.onClick = [this] { doLogout ({}); };
    FlowlineLookAndFeel::setVariant (languageButton, "ghost");
    languageButton.onClick = [this] { chooseLanguage (! i18n::english()); };
    FlowlineLookAndFeel::setVariant (englishButton, "primary");
    FlowlineLookAndFeel::setVariant (serbianButton, "secondary");
    englishButton.onClick = [this] { chooseLanguage (true); };
    serbianButton.onClick = [this] { chooseLanguage (false); };

    // sign-in screen
    styleLabel (loginIntro, fonts::ui (15.0f), palette::muted, juce::Justification::centred);
    styleLabel (userCaption, fonts::medium (13.0f), palette::muted);
    styleLabel (passCaption, fonts::medium (13.0f), palette::muted);
    styleLabel (loginMessage, fonts::ui (13.5f), palette::red, juce::Justification::centred);
    styleEditor (userEditor);
    styleEditor (passEditor);
    passEditor.setPasswordCharacter ((juce::juce_wchar) 0x2022);
    userEditor.setText (processor.getAccount().me.username, false);
    userEditor.onReturnKey = [this] { passEditor.grabKeyboardFocus(); };
    passEditor.onReturnKey = [this] { doLogin(); };
    FlowlineLookAndFeel::setVariant (loginButton, "primary");
    loginButton.onClick = [this] { doLogin(); };
    registerLink.setURL (juce::URL (processor.getAccount().server + "/registracija"));
    registerLink.setFont (fonts::medium (13.5f), false, juce::Justification::centred);

    // stream
    styleLabel (statusLabel, fonts::display (22.0f), palette::text);
    styleLabel (timerLabel, fonts::mono (20.0f), palette::muted, juce::Justification::centredRight);
    styleLabel (messageLabel, fonts::ui (13.0f), palette::muted);
    styleLabel (linkLabel, fonts::mono (13.0f), palette::oak);
    FlowlineLookAndFeel::setVariant (startButton, "primary");
    FlowlineLookAndFeel::setVariant (stopButton, "secondary");
    FlowlineLookAndFeel::setVariant (copyButton, "secondary");
    FlowlineLookAndFeel::setVariant (trialButton, "primary");
    trialButton.onClick = [this] { startTrial(); };
    FlowlineLookAndFeel::setVariant (moveButton, "primary");
    moveButton.onClick = [this] { moveLicenseHere(); };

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
            copiedTicks = 45; // "Copied" for 1.5 s
            refresh();
        }
    };
    muteToggle.setToggleState (processor.getStreamer().isMutedForListeners(), juce::dontSendNotification);
    muteToggle.onClick = [this] { processor.getStreamer().setMutedForListeners (muteToggle.getToggleState()); refresh(); };
    talkToggle.setToggleState (processor.getStreamer().isTalkback(), juce::dontSendNotification);
    talkToggle.onClick = [this] { processor.saveTalkback (talkToggle.getToggleState()); refresh(); };
    talkSlider.setSliderStyle (juce::Slider::LinearHorizontal);
    talkSlider.setTextBoxStyle (juce::Slider::NoTextBox, false, 0, 0);
    talkSlider.setRange (0.0, 1.5, 0.01);
    talkSlider.setValue (processor.getStreamer().getTalkbackGain(), juce::dontSendNotification);
    talkSlider.setColour (juce::Slider::trackColourId, palette::oak);
    talkSlider.setColour (juce::Slider::backgroundColourId, palette::border);
    talkSlider.setColour (juce::Slider::thumbColourId, palette::text);
    talkSlider.onValueChange = [this] { processor.getStreamer().setTalkbackGain ((float) talkSlider.getValue()); };
    talkSlider.onDragEnd = [this] { processor.saveTalkVolume ((float) talkSlider.getValue()); };
    talkSlider.setDoubleClickReturnValue (true, 0.8);
    styleLabel (talkLabel, fonts::ui (12.5f), palette::oak);

    // listeners
    styleLabel (listenersCountLabel, fonts::mono (11.5f), palette::muted, juce::Justification::centredRight);
    styleLabel (hintLabel, fonts::ui (12.0f), palette::faint, juce::Justification::topLeft);
    styleEditor (searchEditor);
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
    knockRow.onPick = [this] (const SiteUser& u) { addListener (u); };
    knockRow.highlight = true;
    resultRows.onAction = [this] (const SiteUser& u) { addListener (u); };
    allowedRows.onAction = [this] (const SiteUser& u) { removeListener (u); };
    allowedRows.statusFor = [this] (const SiteUser& u)
    {
        auto& s = processor.getStreamer();
        if (! s.isActive())
            return tr ("picked", "izabran");
        // how long ago, short: "now", "4 min", "2 h"
        const auto ago = [] (juce::int64 since)
        {
            const auto mins = (juce::Time::currentTimeMillis() - since) / 60000;
            return mins < 1 ? tr ("now", "sad") : mins < 60 ? juce::String (mins) + " min" : juce::String (mins / 60) + " h";
        };
        const auto sep = " " + juce::String::charToString ((juce::juce_wchar) 0x00B7) + " ";
        for (auto& p : s.getPresence())
            if (p.id == u.id)
            {
                if (p.state == "listening")
                    return tr ("listening", "sluša") + sep + ago (p.since);
                if (p.state == "opened")
                    return tr ("link open", "link otvoren") + sep + ago (p.since);
                if (p.state == "left")
                    return tr ("stopped", "više ne sluša") + sep + ago (p.since);
            }
        return s.getListenerNames().contains (u.username) ? tr ("listening", "sluša") : tr ("invited", "pozvan");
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
    styleLabel (losslessHint, fonts::mono (11.5f), palette::muted, juce::Justification::centredRight);
    losslessToggle.setToggleState (processor.getStreamer().isLossless(), juce::dontSendNotification);
    losslessToggle.onClick = [this] { processor.saveLossless (losslessToggle.getToggleState()); refresh(); };

    styleEditor (noteEditor);
    noteEditor.setFont (fonts::ui (14.0f));
    noteEditor.setInputRestrictions (200);
    noteEditor.onReturnKey = [this] { noteButton.triggerClick(); };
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
             &accountLabel, &licenseLabel, &logoutButton, &languageButton, &englishButton, &serbianButton,
             &loginIntro, &userCaption, &passCaption, &userEditor, &passEditor, &loginButton, &loginMessage, &registerLink,
             &statusLabel, &timerLabel, &messageLabel, &linkLabel, &startButton, &stopButton, &copyButton, &trialButton, &moveButton, &muteToggle,
             &talkToggle, &talkSlider, &talkLabel,
             &listenersCountLabel, &searchEditor, &recentRow, &knockRow, &allowedRows, &hintLabel,
             &meter, &quality128, &quality192, &quality256, &quality320, &qualityHint, &losslessToggle, &losslessHint,
             &noteEditor, &noteButton, &noteClear, &noteCurrent, &commentsCountLabel, &commentList,
             &resultRows })
        addChildComponent (c);

    applyLanguage();
    setSize (W, H);

    // Screenshots for the website only: FLOWLINE_SCREENSHOT_PICK="2:marko,3:ana" puts those people
    // on the list at start (no typing needed). Ignored when the variable is not set.
    for (auto& entry : juce::StringArray::fromTokens (juce::SystemStats::getEnvironmentVariable ("FLOWLINE_SCREENSHOT_PICK", {}), ",", {}))
        if (const int id = entry.upToFirstOccurrenceOf (":", false, false).getIntValue(); id > 0)
            processor.getAllowed().push_back ({ id, entry.fromFirstOccurrenceOf (":", false, false) });

    showScreen();
    if (loggedIn())
        fetchAccount(); // licence may have changed since last time
    startTimerHz (30);
}

FlowlineView::~FlowlineView()
{
    setLookAndFeel (nullptr);
}

void FlowlineView::applyLanguage()
{
    loginIntro.setText (tr ("Your mix, live, only for your clients. Sign in with your studioleflow.com account.", "Miks uživo, samo za vaše klijente. Prijavite se nalogom sa sajta studioleflow.com."), juce::dontSendNotification);
    userCaption.setText (tr ("Email or username", "Email ili korisničko ime"), juce::dontSendNotification);
    passCaption.setText (tr ("Password", "Lozinka"), juce::dontSendNotification);
    registerLink.setButtonText (tr ("No account? Create one on the site", "Nemate nalog? Napravite ga na sajtu"));
    muteToggle.setButtonText (tr ("Mute for listeners", "Utišaj za slušaoce"));
    muteToggle.setTooltip (tr ("Listeners hear nothing for now, the stream stays open. Nothing changes in the studio.", "Slušaoci privremeno ne čuju ništa, prenos ostaje otvoren. U studiju se ništa ne menja."));
    talkToggle.setButtonText (tr ("Talkback", "Talkback"));
    talkToggle.setTooltip (tr ("Listeners can hold a button on their page and talk to you; you hear them here. Their voice never goes back into the stream or into an offline export.",
                               "Slušaoci mogu da drže dugme na svojoj stranici i da vam se obrate, a vi ih čujete ovde. Glas se ne vraća u prenos niti ulazi u offline eksport."));
    talkSlider.setTooltip (tr ("How loud the client's voice is in the studio", "Koliko se glas klijenta čuje u studiju"));
    hintLabel.setText (tr ("Only the people you pick can listen, signed in. They get the link on the site.", "Izabrani dobijaju obaveštenje na sajtu sa linkom. Slušaju samo oni, prijavljeni na svoj nalog."), juce::dontSendNotification);
    searchEditor.setTextToShowWhenEmpty (tr ("Find a client by their site username", "Pronađite klijenta po imenu sa sajta"), palette::faint);
    resultRows.actionText = tr ("Add", "Dodaj");
    resultRows.emptyText = tr ("No user with that name", "Nema korisnika sa tim imenom");
    allowedRows.actionText = tr ("Remove", "Ukloni");
    allowedRows.emptyText = tr ("Nobody yet. Add a client above.", "Još niko. Dodajte klijenta iznad.");
    losslessToggle.setButtonText (tr ("Lossless, 24-bit", "Lossless, 24-bit"));
    losslessToggle.setTooltip (tr ("Uncompressed 24-bit at the project's sample rate, for listeners on a fast connection. The others stay on the quality above.",
                                   "Nekompresovano, 24-bit na sample rate-u projekta, za slušaoce na brzoj vezi. Ostali ostaju na kvalitetu iznad."));
    noteEditor.setTextToShowWhenEmpty (tr ("E.g. version B is up next", "Npr. sad ide verzija B"), palette::faint);
    noteButton.setButtonText (tr ("Send", "Pošalji"));
    logoutButton.setButtonText (tr ("Sign out", "Odjava"));
    languageButton.setButtonText (i18n::english() ? "Srpski" : "English"); // offers the other one
    loginButton.setButtonText (tr ("Sign in", "Prijavi se"));
    startButton.setButtonText (tr ("Start streaming", "Pokreni prenos"));
    trialButton.setButtonText (tr ("Start the free trial", "Pokreni besplatnu probu"));
    moveButton.setButtonText (tr ("Move the licence to this computer", "Prebaci licencu na ovaj računar"));
    stopButton.setButtonText (tr ("Stop streaming", "Zaustavi prenos"));
    noteClear.setButtonText (tr ("Remove", "Ukloni"));
}

bool FlowlineView::choosingLanguage() const
{
    return ! processor.isLanguageChosen();
}

void FlowlineView::chooseLanguage (bool english)
{
    processor.saveLanguage (english);
    loginMessage.setText ({}, juce::dontSendNotification);
    applyLanguage();
    showScreen();
    for (auto* c : std::initializer_list<juce::Component*> { &allowedRows, &resultRows, &recentRow, &knockRow, &commentList })
        c->repaint();
}

bool FlowlineView::loggedIn() const
{
    return processor.getAccount().token.isNotEmpty();
}

void FlowlineView::showScreen()
{
    const bool picking = choosingLanguage();
    const bool in = loggedIn() && ! picking;
    englishButton.setVisible (picking);
    serbianButton.setVisible (picking);
    languageButton.setVisible (! picking);
    for (auto* c : std::initializer_list<juce::Component*> { &loginIntro, &userCaption, &passCaption, &userEditor,
                                                            &passEditor, &loginButton, &loginMessage, &registerLink })
        c->setVisible (! in && ! picking);
    for (auto* c : std::initializer_list<juce::Component*> {
             &accountLabel, &licenseLabel, &logoutButton, &statusLabel, &timerLabel, &messageLabel, &linkLabel,
             &startButton, &stopButton, &copyButton, &trialButton, &moveButton, &muteToggle, &talkToggle, &talkSlider, &talkLabel, &listenersCountLabel, &searchEditor, &allowedRows,
             &hintLabel, &meter, &quality128, &quality192, &quality256, &quality320, &qualityHint, &losslessToggle, &losslessHint, &noteEditor,
             &noteButton, &commentsCountLabel, &commentList })
        c->setVisible (in);
    updateRowLists();
    refresh();
    repaint();
}

void FlowlineView::setQuality (int bps)
{
    processor.saveBitrate (bps);
    refresh();
}

//==============================================================================
void FlowlineView::doLogin()
{
    if (loginBusy)
        return;
    const auto user = userEditor.getText().trim();
    const auto pass = passEditor.getText();
    if (user.isEmpty() || pass.isEmpty())
    {
        loginMessage.setText (tr ("Enter your email or username and password.", "Unesite email ili korisničko ime i lozinku."), juce::dontSendNotification);
        return;
    }
    loginBusy = true;
    loginButton.setEnabled (false);
    loginButton.setButtonText (tr ("Signing in...", "Prijavljivanje..."));
    loginMessage.setText ({}, juce::dontSendNotification);

    const auto server = processor.getAccount().server;
    juce::Component::SafePointer<FlowlineView> safe (this);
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
            ed.loginButton.setButtonText (tr ("Sign in", "Prijavi se"));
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
            acc.device = SiteApi::parseDevice (me.json);
            acc.licenseKnown = true;
            ed.processor.saveLogin();
            ed.passEditor.clear();
            ed.nextAccountCheck = juce::Time::currentTimeMillis() + 10 * 60 * 1000;
            ed.showScreen();
        });
    });
}

void FlowlineView::doLogout (const juce::String& reason)
{
    processor.clearLogin();
    trialError.clear();
    moveError.clear();
    searchEditor.clear();
    searchResults.clear();
    userEditor.setText ({}, false);
    loginMessage.setText (reason, juce::dontSendNotification);
    showScreen();
}

void FlowlineView::startTrial()
{
    if (trialBusy)
        return;
    trialBusy = true;
    trialButton.setEnabled (false);
    auto& acc = processor.getAccount();
    const auto server = acc.server;
    const auto token = acc.token;
    juce::Component::SafePointer<FlowlineView> safe (this);
    juce::Thread::launch ([safe, server, token]
    {
        auto r = SiteApi::startTrial (server, token);
        auto me = r.ok() || r.status == 409 ? SiteApi::me (server, token) : SiteApi::Response {};
        juce::MessageManager::callAsync ([safe, r, me, token]
        {
            if (safe == nullptr)
                return;
            auto& ed = *safe;
            ed.trialBusy = false;
            ed.trialButton.setEnabled (true);
            auto& acc = ed.processor.getAccount();
            if (acc.token != token)
                return;
            if (me.ok())
            {
                acc.license = SiteApi::parseLicense (me.json);
                acc.device = SiteApi::parseDevice (me.json);
                acc.licenseKnown = true;
            }
            const auto why = r.json["code"].toString();
            ed.trialError = r.ok() ? juce::String()
                          : r.status == 409 && why == "device" ? tr ("The free trial has already been used on this computer.", "Probni period je na ovom računaru već iskorišćen.")
                          : r.status == 409 && why == "unavailable" ? tr ("The free trial isn't available here. If you think this is a mistake, contact the studio.",
                                                                          "Probni period ovde nije dostupan. Ako mislite da je greška, javite se studiju.")
                          : r.status == 409 && why == "email" ? tr ("Use a permanent email address for the free trial.", "Za probni period koristite stalnu email adresu.")
                          : r.status == 400 && why == "update" ? tr ("Please update Flowline from studioleflow.com/flowline.", "Ažurirajte Flowline sa studioleflow.com/flowline.")
                          : r.status == 409 ? tr ("The free trial has already been used on this account.", "Probni period je za ovaj nalog već iskorišćen.")
                                            : r.errorText();
            ed.refresh();
        });
    });
}

void FlowlineView::moveLicenseHere()
{
    if (moveBusy)
        return;
    moveBusy = true;
    moveButton.setEnabled (false);
    auto& acc = processor.getAccount();
    const auto server = acc.server;
    const auto token = acc.token;
    juce::Component::SafePointer<FlowlineView> safe (this);
    juce::Thread::launch ([safe, server, token]
    {
        auto r = SiteApi::moveDevice (server, token);
        auto me = SiteApi::me (server, token);
        juce::MessageManager::callAsync ([safe, r, me, token]
        {
            if (safe == nullptr)
                return;
            auto& ed = *safe;
            ed.moveBusy = false;
            ed.moveButton.setEnabled (true);
            auto& acc = ed.processor.getAccount();
            if (acc.token != token)
                return;
            if (me.ok())
            {
                acc.license = SiteApi::parseLicense (me.json);
                acc.device = SiteApi::parseDevice (me.json);
                acc.licenseKnown = true;
            }
            ed.moveError = r.ok() ? juce::String()
                         : r.status == 409 ? tr ("The licence was moved recently. Try again later or contact the studio.",
                                                 "Licenca je nedavno prebačena. Pokušajte kasnije ili se javite studiju.")
                                           : r.errorText();
            ed.lastHandledError.clear();
            ed.refresh();
        });
    });
}

void FlowlineView::fetchAccount()
{
    auto& acc = processor.getAccount();
    nextAccountCheck = juce::Time::currentTimeMillis() + 10 * 60 * 1000;
    const auto server = acc.server;
    const auto token = acc.token;
    juce::Component::SafePointer<FlowlineView> safe (this);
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
                ed.doLogout (tr ("Your sign-in has expired. Please sign in again.", "Prijava je istekla. Prijavite se ponovo."));
                return;
            }
            if (! me.ok())
                return; // offline: keep the last known state, retry later
            acc.me.id = (int) me.json["id"];
            acc.me.username = me.json["username"].toString();
            acc.license = SiteApi::parseLicense (me.json);
            acc.device = SiteApi::parseDevice (me.json);
            acc.licenseKnown = true;
            ed.refresh();
        });
    });
}

void FlowlineView::runSearch()
{
    const auto q = searchEditor.getText().trim();
    if (q.length() < 2)
        return;
    const int seq = searchSeq;
    auto& acc = processor.getAccount();
    const auto server = acc.server;
    const auto token = acc.token;
    juce::Component::SafePointer<FlowlineView> safe (this);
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

void FlowlineView::addListener (const SiteUser& u)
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

void FlowlineView::removeListener (const SiteUser& u)
{
    auto& allowed = processor.getAllowed();
    allowed.erase (std::remove_if (allowed.begin(), allowed.end(), [&] (const SiteUser& a) { return a.id == u.id; }), allowed.end());
    processor.pushAllowedToStreamer(); // live: they are cut off right away
    updateRowLists();
}

void FlowlineView::updateRowLists()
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
    recentRow.lead = tr ("Recent:", "Nedavno:");

    // people not on the list who opened the link: one click adds them (they take the place of "Recent")
    std::vector<SiteUser> knocking;
    for (auto& k : processor.getStreamer().getKnocks())
        if (! isChosen (k.id))
            knocking.push_back ({ k.id, k.username });
    knockRow.lead = tr ("Wants to listen:", "Želi da sluša:");
    knockRow.setUsers (knocking);
    const bool knocks = loggedIn() && ! typing && ! knocking.empty();
    knockRow.setVisible (knocks);
    recentRow.setVisible (loggedIn() && ! typing && ! recent.empty() && ! knocks);

    allowedRows.setRows (processor.getAllowed());
}

//==============================================================================
void FlowlineView::timerCallback()
{
    // meter every tick (30 Hz): a real value, the send level
    meter.push (processor.takePeak (0), processor.takePeak (1), 1.0 / 30.0);
    {
        // momentary loudness: the last 400 ms (12 ticks) of K-weighted energy
        double e = 0.0;
        int n = 0;
        processor.takeLoudness (e, n);
        loudEnergy[(size_t) loudPos] = e;
        loudSamples[(size_t) loudPos] = n;
        loudPos = (loudPos + 1) % (int) loudEnergy.size();
        double sum = 0.0;
        int count = 0;
        for (size_t i = 0; i < loudEnergy.size(); ++i)
        {
            sum += loudEnergy[i];
            count += loudSamples[i];
        }
        meter.setLoudness (count > 0 && sum > 1.0e-12 ? (float) (-0.691 + 10.0 * std::log10 (sum / count)) : -100.0f);
    }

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
                doLogout (tr ("Your sign-in has expired. Please sign in again.", "Prijava je istekla. Prijavite se ponovo."));
                return;
            }
            if (code == "license" || code == "device")
                fetchAccount();
        }
    }
    refresh();
}

void FlowlineView::refresh()
{
    if (! loggedIn())
        return;
    auto& acc = processor.getAccount();
    auto& s = processor.getStreamer();
    const auto state = s.getState();

    accountLabel.setText (acc.me.username, juce::dontSendNotification);
    talkToggle.setToggleState (s.isTalkback(), juce::dontSendNotification);
    talkSlider.setEnabled (s.isTalkback());
    talkSlider.setAlpha (s.isTalkback() ? 1.0f : 0.4f);
    {
        const auto talker = s.getTalker();
        const auto text = talker.isEmpty() ? juce::String() : talker + tr (" is talking", " govori");
        if (talkLabel.getText() != text)
            talkLabel.setText (text, juce::dontSendNotification);
    }
    // the one-hour trial runs out while the window is open: stop offering Start (the server cuts a running stream)
    if (acc.licenseKnown && acc.license.active && acc.license.trial && acc.license.until.isNotEmpty()
        && juce::Time::fromISO8601 (acc.license.until).toMilliseconds() <= juce::Time::currentTimeMillis())
        acc.license.active = false;
    if (acc.licenseKnown)
    {
        licenseLabel.setText (SiteApi::describeLicense (acc.license), juce::dontSendNotification);
        licenseLabel.setColour (juce::Label::textColourId, acc.license.active ? (acc.license.daysLeft <= 7 ? palette::amber : palette::green)
                                                                               : acc.license.trialAvailable ? palette::oak : palette::red);
    }
    else
    {
        licenseLabel.setText (tr ("Checking licence...", "Proveravam licencu..."), juce::dontSendNotification);
        licenseLabel.setColour (juce::Label::textColourId, palette::muted);
    }

    juce::String label;
    switch (state)
    {
        case LiveStreamer::State::Off:          label = tr ("Not streaming", "Prenos nije pokrenut"); statusLevel = 0; statusColour = palette::muted; break;
        case LiveStreamer::State::Connecting:   label = tr ("Connecting", "Povezivanje");         statusLevel = 1; statusColour = palette::amber; break;
        case LiveStreamer::State::Live:         label = s.isMutedForListeners() ? tr ("Live, muted", "Uživo, utišano") : tr ("Live", "Uživo");
                                                statusLevel = 3; statusColour = palette::oak; break;
        case LiveStreamer::State::Reconnecting: label = tr ("Connection lost, reconnecting", "Veza prekinuta, ponovo se povezujem"); statusLevel = 1; statusColour = palette::amber; break;
        case LiveStreamer::State::Error:        label = tr ("Error", "Greška"); statusLevel = 3; statusColour = palette::red; break;
    }
    statusLabel.setText (label, juce::dontSendNotification);
    statusLabel.setColour (juce::Label::textColourId, state == LiveStreamer::State::Live ? palette::oak
                                                      : state == LiveStreamer::State::Error ? palette::red : palette::text);
    const auto since = s.getLiveSinceMs();
    timerLabel.setText (s.isActive() && since > 0 ? formatElapsed (juce::Time::currentTimeMillis() - since) : juce::String(),
                        juce::dontSendNotification);

    auto msg = s.getMessage();
    if (msg.isEmpty() && s.isActive() && s.isMutedForListeners())
        msg = tr ("Listeners hear nothing right now. Nothing changes in the studio.", "Slušaoci trenutno ne čuju ništa. U studiju se ništa ne menja.");
    const bool canTry = acc.licenseKnown && ! acc.license.active && acc.license.trialAvailable && ! s.isActive();
    if (msg.isEmpty() && trialError.isNotEmpty())
        msg = trialError;
    if (msg.isEmpty() && canTry)
        msg = tr ("One hour free, once. The clock starts when you press the button.",
                  "Sat vremena besplatno, jednom. Vreme počinje kad pritisnete dugme.");
    if (msg.isEmpty() && ! s.isActive() && ! (acc.licenseKnown && acc.license.active) && acc.licenseKnown)
        msg = tr ("Streaming needs a valid licence.", "Za prenos je potrebna važeća licenca.");
    // licence locked to another computer: offer to move it here (once per 30 days)
    const bool elsewhere = acc.licenseKnown && acc.license.active && acc.device.state == "other" && ! s.isActive();
    const bool canMove = elsewhere && acc.device.canMove;
    if (elsewhere && moveError.isNotEmpty())
        msg = moveError;
    else if (elsewhere && acc.device.trialLocked)
        msg = tr ("The free trial only works on the computer it was started on.", "Probni period radi samo na računaru na kom je pokrenut.");
    else if (elsewhere && canMove)
        msg = tr ("Your licence is locked to another computer. You can move it here once every 30 days.",
                  "Licenca je vezana za drugi računar. Ovde je možete prebaciti jednom u 30 dana.");
    else if (elsewhere)
    {
        const auto t = juce::Time::fromISO8601 (acc.device.moveAvailableAt);
        const auto day = i18n::english() ? juce::String (t.getDayOfMonth()) + " " + t.getMonthName (true)
                                         : juce::String (t.getDayOfMonth()) + ". " + juce::String (t.getMonth() + 1) + ".";
        msg = tr ("Your licence is locked to another computer. You can move it here from ", "Licenca je vezana za drugi računar. Ovde je možete prebaciti od ")
              + day + tr (", or contact the studio.", ", ili se javite studiju.");
    }
    messageLabel.setText (msg, juce::dontSendNotification);
    // the trial / move button takes the place of Start / Stop
    trialButton.setVisible (canTry);
    moveButton.setVisible (canMove);
    startButton.setVisible (! canTry && ! canMove && ! s.isActive());
    stopButton.setVisible (! canTry && ! canMove && s.isActive());
    messageLabel.setText (msg, juce::dontSendNotification);

    const auto link = s.getLink();
    linkLabel.setText (link.isNotEmpty() ? link.fromFirstOccurrenceOf ("://", false, false) : tr ("The link appears when you start streaming", "Link se pojavljuje kad pokrenete prenos"),
                       juce::dontSendNotification);
    linkLabel.setFont (link.isNotEmpty() ? fonts::mono (13.0f) : fonts::ui (13.5f));
    linkLabel.setColour (juce::Label::textColourId, link.isNotEmpty() ? palette::oak : palette::faint);

    startButton.setEnabled (! s.isActive() && acc.licenseKnown && acc.license.active && ! elsewhere);
    stopButton.setEnabled (s.isActive());
    copyButton.setEnabled (link.isNotEmpty() && s.isActive());
    copyButton.setButtonText (copiedTicks > 0 ? tr ("Copied", "Kopirano") : tr ("Copy", "Kopiraj"));

    // listeners
    const int allowedCount = (int) processor.getAllowed().size();
    const int listening = s.getListenerCount();
    listenersCountLabel.setText (s.isActive() ? juce::String (listening) + " / " + juce::String (allowedCount) + tr (" listening", " sluša")
                                              : juce::String (allowedCount) + tr (" picked", " izabrano"),
                                 juce::dontSendNotification);
    allowedRows.repaint();
    {
        juce::String key;
        for (auto& k : s.getKnocks())
            key << k.id << ",";
        if (key != knockKey)
        {
            knockKey = key;
            updateRowLists();
        }
    }

    // quality
    const int br = s.getBitrate();
    quality128.setToggleState (br == 128000, juce::dontSendNotification);
    quality192.setToggleState (br == 192000, juce::dontSendNotification);
    quality256.setToggleState (br == 256000, juce::dontSendNotification);
    quality320.setToggleState (br == 320000, juce::dontSendNotification);

    // lossless: what it costs in upload, and who is on it
    losslessToggle.setToggleState (s.isLossless(), juce::dontSendNotification);
    qualityHint.setText (tr ("kb/s per listener, changes while streaming. Slow internet in the studio: pick less.",
                             "kb/s po slušaocu, menja se i tokom prenosa. Sporiji internet u studiju: manje."),
                         juce::dontSendNotification);
    if (s.isLossless())
    {
        // what it costs in upload per listener, and how many are on it while streaming
        const double rate = processor.getSampleRate() > 0 ? processor.getSampleRate() : 48000.0;
        auto text = juce::String (rate * 2.0 * 24.0 / 1.0e6, 1) + tr (" Mb/s each", " Mb/s po slušaocu");
        if (s.isActive())
            text << "  " << juce::String (s.getLosslessListenerCount()) << " / " << juce::String (s.getListenerCount());
        losslessHint.setText (text, juce::dontSendNotification);
    }
    else
        losslessHint.setText ({}, juce::dontSendNotification);

    // note
    const auto note = s.getNote();
    noteCurrent.setText (note.isNotEmpty() ? tr ("On screen: ", "Na ekranu: ") + note : juce::String(), juce::dontSendNotification);
    noteCurrent.setVisible (note.isNotEmpty());
    noteClear.setVisible (note.isNotEmpty());

    // comments
    const auto comments = s.getComments();
    const bool fresh = ! comments.empty() && juce::Time::currentTimeMillis() - comments.front().at < 60000;
    commentsCountLabel.setText (juce::String ((int) comments.size()), juce::dontSendNotification);
    commentsCountLabel.setColour (juce::Label::textColourId, fresh ? palette::oak : palette::faint);
    commentList.setComments (comments);

    repaint (0, 0, colSplit, 180);
    repaint (0, footerY, W, H - footerY);
}

void FlowlineView::paint (juce::Graphics& g)
{
    g.fillAll (palette::bg);

    if (choosingLanguage())
    {
        const int cx = W / 2;
        if (logo.isValid())
        {
            const int lh = 44, lw = logo.getWidth() * lh / logo.getHeight();
            g.drawImage (logo, cx - lw / 2, 133, lw, lh, 0, 0, logo.getWidth(), logo.getHeight());
        }
        g.setColour (palette::text);
        g.setFont (fonts::display (36.0f));
        g.drawText ("Flowline", 0, 187, W, 44, juce::Justification::centred);
        g.setColour (palette::oak);
        g.fillRect (cx - 18, 239, 36, 2);
        g.setColour (palette::muted);
        g.setFont (fonts::ui (15.0f));
        g.drawText ("Choose your language", 0, 265, W, 22, juce::Justification::centred);
        g.drawText ("Izaberite jezik", 0, 287, W, 22, juce::Justification::centred);
        g.setColour (palette::faint);
        g.setFont (fonts::ui (12.5f));
        g.drawText (juce::String::fromUTF8 ("You can change it later, top right. / Možete ga promeniti kasnije, gore desno."),
                    0, 401, W, 18, juce::Justification::centred);
        return;
    }

    if (! loggedIn())
    {
        // centered sign-in card
        const int cx = W / 2;
        if (logo.isValid())
        {
            const int lh = 44, lw = logo.getWidth() * lh / logo.getHeight();
            g.drawImage (logo, cx - lw / 2, 93, lw, lh, 0, 0, logo.getWidth(), logo.getHeight());
        }
        g.setColour (palette::text);
        g.setFont (fonts::display (36.0f));
        g.drawText ("Flowline", 0, 147, W, 44, juce::Justification::centred);
        g.setColour (palette::oak);
        g.fillRect (cx - 18, 199, 36, 2);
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
    auto avatar = juce::Rectangle<float> ((float) (headerRight - 34), 19.0f, 34.0f, 34.0f);
    g.setColour (palette::oak);
    g.fillEllipse (avatar);
    g.setColour (palette::bg);
    g.setFont (fonts::bold (15.0f));
    g.drawText (initials (processor.getAccount().me.username), avatar, juce::Justification::centred);

    // right column: a step lighter, like a rack unit beside the main surface
    g.setColour (palette::panel);
    g.fillRect (colSplit, 72, W - colSplit, footerY - 72);

    g.setColour (palette::border);
    g.drawHorizontalLine (72, 0.0f, (float) W);
    g.drawVerticalLine (colSplit, 72.0f, (float) footerY);

    // footer: what goes out, in numbers
    g.setColour (palette::bg.darker (0.25f));
    g.fillRect (0, footerY, W, H - footerY);
    g.setColour (palette::border);
    g.drawHorizontalLine (footerY, 0.0f, (float) W);
    {
        auto& s = processor.getStreamer();
        const double rate = processor.getSampleRate() > 0 ? processor.getSampleRate() : 48000.0;
        const auto dot = " " + juce::String::charToString ((juce::juce_wchar) 0x00B7) + " ";
        juce::String left = juce::String (rate / 1000.0, rate == std::floor (rate / 1000.0) * 1000.0 ? 0 : 1) + " kHz"
                          + dot + "Opus " + juce::String (s.getBitrate() / 1000) + " kb/s";
        if (s.isLossless())
            left << dot << "PCM 24-bit";
        if (s.isActive())
            left << dot << juce::String (s.getListenerCount()) << tr (" listening", " slu\u0161a");
        g.setFont (fonts::mono (11.0f));
        g.setColour (palette::faint);
        g.drawText (left, pad, footerY, W / 2, H - footerY, juce::Justification::centredLeft);
        g.drawText ("Flowline " JucePlugin_VersionString, W / 2, footerY, W / 2 - pad - 14, H - footerY, juce::Justification::centredRight);
    }

    // left column
    sectionLabel (g, "01", tr ("Stream", "Prenos"), pad, 92);
    const int baseY = 132;
    const int heights[] = { 6, 10, 15 };
    for (int i = 0; i < 3; ++i)
    {
        g.setColour (statusColour.withAlpha (i < statusLevel ? 1.0f : 0.22f));
        g.fillRect ((float) (pad + i * 6), (float) (baseY - heights[i]), 4.0f, (float) heights[i]);
    }
    // link box
    auto linkBox = juce::Rectangle<float> ((float) pad, 166.0f, (float) leftW, 46.0f);
    g.setColour (palette::bg.darker (0.25f));
    g.fillRoundedRectangle (linkBox, 8.0f);
    g.setColour (palette::border);
    g.drawRoundedRectangle (linkBox.reduced (0.5f), 8.0f, 1.0f);

    g.setColour (palette::border);
    g.drawHorizontalLine (330, (float) pad, (float) (colSplit - 12));
    sectionLabel (g, "02", tr ("Who can listen", "Ko sme da sluša"), pad, 346);

    // right column
    sectionLabel (g, "03", tr ("Output to listeners", "Izlaz ka slušaocima"), rightX, 92);
    g.setColour (palette::border);
    g.drawHorizontalLine (194, (float) rightX, (float) (W - pad));
    sectionLabel (g, "04", tr ("Quality", "Kvalitet"), rightX, 210);
    g.setColour (palette::border);
    g.drawHorizontalLine (340, (float) rightX, (float) (W - pad));
    sectionLabel (g, "05", tr ("Note to listeners", "Poruka slušaocima"), rightX, 354);
    g.setColour (palette::border);
    g.drawHorizontalLine (448, (float) rightX, (float) (W - pad));
    sectionLabel (g, "06", tr ("Comments", "Komentari"), rightX, 462);
}

void FlowlineView::resized()
{
    // sign-in screen (centered column)
    const int cw = 380, cx = (W - cw) / 2;
    loginIntro.setBounds (cx - 30, 211, cw + 60, 40);
    userCaption.setBounds (cx, 271, cw, 18);
    userEditor.setBounds (cx, 293, cw, 44);
    passCaption.setBounds (cx, 349, cw, 18);
    passEditor.setBounds (cx, 371, cw, 44);
    loginButton.setBounds (cx, 435, cw, 46);
    loginMessage.setBounds (cx - 30, 491, cw + 60, 22);
    registerLink.setBounds (cx, 523, cw, 24);

    // header
    logoutButton.setBounds (W - pad - 84, 21, 84, 30);
    languageButton.setBounds (W - pad - 84 - 4 - 72, 21, 72, 30);
    accountLabel.setBounds (headerRight - 34 - 12 - 300, 18, 300, 20);
    licenseLabel.setBounds (headerRight - 34 - 12 - 300, 37, 300, 18);
    englishButton.setBounds (W / 2 - 190, 333, 184, 46);
    serbianButton.setBounds (W / 2 + 6, 333, 184, 46);

    // left: stream
    statusLabel.setBounds (pad + 26, 112, 260, 24);
    timerLabel.setBounds (colSplit - 12 - 140, 112, 140, 24);
    messageLabel.setBounds (pad, 140, leftW, 18);
    linkLabel.setBounds (pad + 14, 166, leftW - 14 - 104, 46);
    copyButton.setBounds (pad + leftW - 96 - 7, 173, 96, 32);
    startButton.setBounds (pad, 228, 210, 44);
    trialButton.setBounds (pad, 228, 340, 44);
    moveButton.setBounds (pad, 228, 340, 44);
    stopButton.setBounds (pad, 228, 210, 44);
    muteToggle.setBounds (pad, 286, 190, 28);
    talkToggle.setBounds (pad + 200, 286, 104, 28);
    talkSlider.setBounds (pad + 308, 286, leftW - 308, 28);
    talkLabel.setBounds (pad, 311, leftW, 17);

    // left: listeners
    listenersCountLabel.setBounds (colSplit - 12 - 160, 342, 160, 20);
    searchEditor.setBounds (pad, 370, leftW, 40);
    recentRow.setBounds (pad + 2, 416, leftW - 2, 22);
    knockRow.setBounds (pad + 2, 416, leftW - 2, 22);
    allowedRows.setBounds (pad, 444, leftW, allowedVisibleRows * UserRows::rowHeight + 1);
    hintLabel.setBounds (pad, 444 + allowedVisibleRows * UserRows::rowHeight + 10, leftW, footerY - (444 + allowedVisibleRows * UserRows::rowHeight + 10) - 6);

    // right
    meter.setBounds (rightX, 112, rightW, 76);
    const int segW = (rightW - 3 * 6) / 4;
    int x = rightX;
    for (auto* b : { &quality128, &quality192, &quality256, &quality320 })
    {
        b->setBounds (x, 232, segW, 32);
        x += segW + 6;
    }
    qualityHint.setBounds (rightX, 270, rightW, 30);
    losslessToggle.setBounds (rightX, 304, 150, 26);
    losslessHint.setBounds (rightX + 150, 304, rightW - 150, 26);
    noteEditor.setBounds (rightX, 374, rightW - 86, 38);
    noteButton.setBounds (W - pad - 78, 374, 78, 38);
    noteCurrent.setBounds (rightX, 416, rightW - 70, 26);
    noteClear.setBounds (W - pad - 64, 416, 64, 26);
    commentsCountLabel.setBounds (W - pad - 120, 458, 120, 20);
    commentList.setBounds (rightX, 484, rightW, footerY - 484 - 18);

    updateRowLists();
}

//==============================================================================
LeFlowLiveEditor::LeFlowLiveEditor (LeFlowLiveProcessor& p)
    : AudioProcessorEditor (&p), proc (p), view (p)
{
    addAndMakeVisible (view);
    setResizable (true, true);
    setResizeLimits (W * 4 / 5, H * 4 / 5, W * 2, H * 2);
    if (auto* c = getConstrainer())
        c->setFixedAspectRatio ((double) W / (double) H);
    const int saved = p.getUiWidth();
    const int width = saved > 0 ? juce::jlimit (W * 4 / 5, W * 2, saved) : W;
    setSize (width, juce::roundToInt (width * (double) H / (double) W));

    // Screenshots for the website: FLOWLINE_UI_SCALE=1.6 draws the window bigger and sharp.
    // Hosts set their own scale; this only matters when the variable is set.
    if (const auto uiScale = juce::SystemStats::getEnvironmentVariable ("FLOWLINE_UI_SCALE", {}).getFloatValue();
        uiScale >= 1.0f && uiScale <= 3.0f)
    {
        setSize (W, H);
        setScaleFactor (uiScale);
    }
}

void LeFlowLiveEditor::resized()
{
    const float scale = (float) getWidth() / (float) W;
    view.setBounds (0, 0, W, H);
    view.setTransform (juce::AffineTransform::scale (scale));
    if (juce::SystemStats::getEnvironmentVariable ("FLOWLINE_UI_SCALE", {}).isEmpty())
        proc.saveUiWidth (getWidth());
}
