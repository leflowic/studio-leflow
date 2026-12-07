#include "PluginEditor.h"

// Studio LeFlow palette: anthracite + natural oak (same tokens as the site).
namespace palette
{
    const juce::Colour bg { 0xff161718 };
    const juce::Colour card { 0xff1e2021 };
    const juce::Colour hover { 0xff26292b };
    const juce::Colour border { 0xff34373a };
    const juce::Colour text { 0xfff1efeb };
    const juce::Colour muted { 0xffa3a19c };
    const juce::Colour oak { 0xffc9a27a };
    const juce::Colour amber { 0xfff59e0b };
    const juce::Colour green { 0xff22c55e };
    const juce::Colour red { 0xffef4444 };
}

namespace
{
    constexpr int W = 560;
    constexpr int H = 520;
    constexpr int pad = 20;
    constexpr int maxResultRows = 4;
    constexpr int allowedVisibleRows = 4;

    void styleButton (juce::TextButton& b, bool primary)
    {
        b.setColour (juce::TextButton::buttonColourId, primary ? palette::oak : palette::card);
        b.setColour (juce::TextButton::buttonOnColourId, primary ? palette::oak : palette::card);
        b.setColour (juce::TextButton::textColourOffId, primary ? palette::bg : palette::text);
        b.setColour (juce::TextButton::textColourOnId, primary ? palette::bg : palette::text);
        b.setColour (juce::ComboBox::outlineColourId, palette::border);
    }

    void styleLabel (juce::Label& l, juce::Colour c, float size)
    {
        l.setColour (juce::Label::textColourId, c);
        l.setFont (juce::FontOptions (size));
        l.setJustificationType (juce::Justification::centredLeft);
        l.setMinimumHorizontalScale (1.0f);
    }

    void styleEditor (juce::TextEditor& e)
    {
        e.setColour (juce::TextEditor::backgroundColourId, palette::card);
        e.setColour (juce::TextEditor::textColourId, palette::text);
        e.setColour (juce::TextEditor::outlineColourId, palette::border);
        e.setColour (juce::TextEditor::focusedOutlineColourId, palette::oak);
        e.setColour (juce::CaretComponent::caretColourId, palette::oak);
        e.setFont (juce::FontOptions (14.0f));
        e.setIndents (8, 7);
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
    g.setColour (palette::card);
    g.fillRect (getLocalBounds());
    g.setColour (palette::border);
    g.drawRect (getLocalBounds());

    if (rows.empty())
    {
        g.setColour (palette::muted);
        g.setFont (juce::FontOptions (13.0f));
        g.drawText (emptyText, juce::Rectangle<int> (10, 0, getWidth() - 20, rowHeight), juce::Justification::centredLeft);
        return;
    }
    for (int i = 0; i < (int) rows.size(); ++i)
    {
        auto r = juce::Rectangle<int> (1, i * rowHeight + 1, getWidth() - 2, rowHeight - 1);
        if (i == hover)
        {
            g.setColour (palette::hover);
            g.fillRect (r);
        }
        if (i > 0)
        {
            g.setColour (palette::border);
            g.drawHorizontalLine (i * rowHeight, 1.0f, (float) getWidth() - 1.0f);
        }
        g.setColour (palette::text);
        g.setFont (juce::FontOptions (14.0f));
        g.drawText (rows[(size_t) i].username, r.reduced (10, 0), juce::Justification::centredLeft);
        g.setColour (i == hover ? palette::oak : palette::muted);
        g.setFont (juce::FontOptions (12.0f));
        g.drawText (actionText, r.reduced (10, 0), juce::Justification::centredRight);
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
LeFlowLiveEditor::LeFlowLiveEditor (LeFlowLiveProcessor& p)
    : AudioProcessorEditor (&p), processor (p)
{
    // header
    styleLabel (accountLabel, palette::muted, 13.0f);
    accountLabel.setJustificationType (juce::Justification::centredRight);
    styleButton (logoutButton, false);
    logoutButton.onClick = [this] { doLogout ({}); };

    // sign-in screen
    styleLabel (loginTitle, palette::text, 17.0f);
    loginTitle.setText ("Prijava", juce::dontSendNotification);
    styleLabel (loginIntro, palette::muted, 13.0f);
    loginIntro.setText ("Prijavite se istim podacima kao na sajtu studioleflow.com.", juce::dontSendNotification);
    styleLabel (userCaption, palette::muted, 12.0f);
    userCaption.setText (juce::String::fromUTF8 ("Email ili korisničko ime"), juce::dontSendNotification);
    styleLabel (passCaption, palette::muted, 12.0f);
    passCaption.setText ("Lozinka", juce::dontSendNotification);
    styleLabel (loginMessage, palette::red, 13.0f);
    styleEditor (userEditor);
    styleEditor (passEditor);
    passEditor.setPasswordCharacter ((juce::juce_wchar) 0x2022);
    userEditor.setText (processor.getAccount().me.username, false);
    userEditor.onReturnKey = [this] { passEditor.grabKeyboardFocus(); };
    passEditor.onReturnKey = [this] { doLogin(); };
    styleButton (loginButton, true);
    loginButton.onClick = [this] { doLogin(); };
    registerLink.setButtonText ("Nemate nalog? Napravite ga na sajtu");
    registerLink.setURL (juce::URL (processor.getAccount().server + "/registracija"));
    registerLink.setColour (juce::HyperlinkButton::textColourId, palette::oak);
    registerLink.setFont (juce::FontOptions (13.0f), false, juce::Justification::centredLeft);

    // main screen
    styleLabel (licenseLabel, palette::muted, 13.0f);
    styleLabel (listenersCaption, palette::text, 14.0f);
    listenersCaption.setText (juce::String::fromUTF8 ("Ko sme da sluša"), juce::dontSendNotification);
    styleLabel (hintLabel, palette::muted, 12.0f);
    hintLabel.setJustificationType (juce::Justification::topLeft);
    hintLabel.setText (juce::String::fromUTF8 ("Izabrani dobijaju obaveštenje na sajtu sa linkom. Slušati mogu samo oni, prijavljeni na svoj nalog."),
                       juce::dontSendNotification);
    styleEditor (searchEditor);
    searchEditor.setTextToShowWhenEmpty (juce::String::fromUTF8 ("Pronađite korisnika sa sajta (najmanje 2 slova)"), palette::muted);
    searchEditor.onTextChange = [this]
    {
        ++searchSeq;
        searchAnswered = false;
        searchDueAt = juce::Time::currentTimeMillis() + 300; // wait until typing pauses
        if (searchEditor.getText().trim().length() < 2)
        {
            searchResults.clear();
            updateRowLists();
        }
    };
    searchEditor.onEscapeKey = [this] { searchEditor.clear(); };

    resultRows.actionText = "Dodaj";
    resultRows.emptyText = "Nema korisnika sa tim imenom";
    resultRows.onAction = [this] (const SiteUser& u) { addListener (u); };
    allowedRows.actionText = "Ukloni";
    allowedRows.emptyText = juce::String::fromUTF8 ("Još niko. Samo vi možete da slušate.");
    allowedRows.onAction = [this] (const SiteUser& u) { removeListener (u); };

    styleLabel (statusLabel, palette::text, 15.0f);
    styleLabel (listenersLabel, palette::muted, 13.0f);
    listenersLabel.setJustificationType (juce::Justification::centredRight);
    styleLabel (messageLabel, palette::muted, 12.0f);
    styleLabel (linkLabel, palette::oak, 13.0f);
    styleButton (startButton, true);
    styleButton (copyButton, false);
    styleButton (stopButton, false);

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
            copiedTicks = 15; // "Kopirano" for 1.5 s
            refresh();
        }
    };

    for (auto* c : std::initializer_list<juce::Component*> {
             &accountLabel, &logoutButton,
             &loginTitle, &loginIntro, &userCaption, &passCaption, &userEditor, &passEditor, &loginButton, &loginMessage, &registerLink,
             &licenseLabel, &listenersCaption, &searchEditor, &allowedRows, &hintLabel,
             &statusLabel, &listenersLabel, &messageLabel, &linkLabel, &startButton, &copyButton, &stopButton,
             &resultRows })
        addChildComponent (c);

    setSize (W, H);
    updateRowLists();
    showScreen();
    if (loggedIn())
        fetchAccount(); // licence may have changed since last time
    startTimerHz (10);
}

LeFlowLiveEditor::~LeFlowLiveEditor() = default;

bool LeFlowLiveEditor::loggedIn() const
{
    return processor.getAccount().token.isNotEmpty();
}

void LeFlowLiveEditor::showScreen()
{
    const bool in = loggedIn();
    for (auto* c : std::initializer_list<juce::Component*> { &loginTitle, &loginIntro, &userCaption, &passCaption, &userEditor,
                                                            &passEditor, &loginButton, &loginMessage, &registerLink })
        c->setVisible (! in);
    for (auto* c : std::initializer_list<juce::Component*> { &accountLabel, &logoutButton, &licenseLabel, &listenersCaption,
                                                            &searchEditor, &allowedRows, &hintLabel, &statusLabel, &listenersLabel,
                                                            &messageLabel, &linkLabel, &startButton, &copyButton, &stopButton })
        c->setVisible (in);
    updateRowLists();
    refresh();
    repaint();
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
        loginMessage.setText (juce::String::fromUTF8 ("Unesite email ili korisničko ime i lozinku."), juce::dontSendNotification);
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
    // results without the ones already chosen
    std::vector<SiteUser> results;
    for (auto& r : searchResults)
    {
        bool chosen = false;
        for (auto& a : processor.getAllowed())
            chosen = chosen || a.id == r.id;
        if (! chosen && (int) results.size() < maxResultRows)
            results.push_back (r);
    }
    resultRows.setRows (results);
    const bool haveAnswer = searchAnswered;
    const bool show = loggedIn() && searchEditor.getText().trim().length() >= 2 && (! results.empty() || haveAnswer);
    resultRows.setVisible (show);
    const int rows = juce::jmax (1, (int) results.size());
    resultRows.setBounds (pad, searchEditor.getBottom() + 2, W - pad * 2, rows * UserRows::rowHeight + 1);
    resultRows.toFront (false);

    allowedRows.setRows (processor.getAllowed());
}

//==============================================================================
void LeFlowLiveEditor::timerCallback()
{
    if (copiedTicks > 0)
        --copiedTicks;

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

    accountLabel.setText ("Prijavljeni kao " + acc.me.username, juce::dontSendNotification);

    if (acc.licenseKnown)
    {
        licenseLabel.setText (SiteApi::describeLicense (acc.license), juce::dontSendNotification);
        licenseLabel.setColour (juce::Label::textColourId, acc.license.active ? (acc.license.daysLeft <= 7 ? palette::amber : palette::green)
                                                                               : palette::red);
    }
    else
    {
        licenseLabel.setText ("Proveravam licencu...", juce::dontSendNotification);
        licenseLabel.setColour (juce::Label::textColourId, palette::muted);
    }

    juce::String label;
    switch (state)
    {
        case LiveStreamer::State::Off:          label = "Prenos nije pokrenut"; statusLevel = 0; statusColour = palette::muted; break;
        case LiveStreamer::State::Connecting:   label = "Povezivanje";         statusLevel = 1; statusColour = palette::amber; break;
        case LiveStreamer::State::Live:         label = juce::String::fromUTF8 ("Uživo");               statusLevel = 3; statusColour = palette::oak;   break;
        case LiveStreamer::State::Reconnecting: label = "Veza prekinuta, ponovo se povezujem"; statusLevel = 1; statusColour = palette::amber; break;
        case LiveStreamer::State::Error:        label = juce::String::fromUTF8 ("Greška");              statusLevel = 3; statusColour = palette::red;   break;
    }
    statusLabel.setText (label, juce::dontSendNotification);
    statusLabel.setColour (juce::Label::textColourId, state == LiveStreamer::State::Live ? palette::oak
                                                      : state == LiveStreamer::State::Error ? palette::red : palette::text);

    const auto names = s.getListenerNames();
    listenersLabel.setText (! s.isActive() ? juce::String()
                            : names.isEmpty() ? juce::String (juce::String::fromUTF8 ("Niko još ne sluša"))
                            : juce::String::fromUTF8 ("Slušaju: ") + names.joinIntoString (", "),
                            juce::dontSendNotification);
    messageLabel.setText (s.getMessage(), juce::dontSendNotification);

    const auto link = s.getLink();
    linkLabel.setText (link.isNotEmpty() ? link : juce::String ("Link se pojavljuje kad se prenos pokrene"), juce::dontSendNotification);
    linkLabel.setColour (juce::Label::textColourId, link.isNotEmpty() ? palette::oak : palette::muted);

    startButton.setEnabled (! s.isActive() && acc.licenseKnown && acc.license.active);
    stopButton.setEnabled (s.isActive());
    copyButton.setEnabled (link.isNotEmpty() && s.isActive());
    copyButton.setButtonText (copiedTicks > 0 ? "Kopirano" : "Kopiraj link");
    repaint (0, 330, getWidth(), 40);
}

void LeFlowLiveEditor::paint (juce::Graphics& g)
{
    g.fillAll (palette::bg);

    g.setColour (palette::text);
    g.setFont (juce::FontOptions (20.0f, juce::Font::bold));
    g.drawText ("LeFlow Live", pad, 16, 200, 26, juce::Justification::centredLeft);
    g.setColour (palette::border);
    g.drawHorizontalLine (56, (float) pad, (float) (W - pad));

    if (! loggedIn())
    {
        g.setColour (palette::oak);
        g.setFont (juce::FontOptions (11.0f));
        g.drawText ("STUDIO LEFLOW / MASTER", W - 220, 20, 200, 20, juce::Justification::centredRight);
        return;
    }

    g.setColour (palette::border);
    g.drawHorizontalLine (98, (float) pad, (float) (W - pad));
    g.drawHorizontalLine (322, (float) pad, (float) (W - pad));

    // level mark: three bars, the number lit says the state (same as the site)
    const int x = pad, baseY = 352;
    const int heights[] = { 5, 9, 13 };
    for (int i = 0; i < 3; ++i)
    {
        g.setColour (statusColour.withAlpha (i < statusLevel ? 1.0f : 0.25f));
        g.fillRect ((float) (x + i * 5), (float) (baseY - heights[i]), 3.0f, (float) heights[i]);
    }
}

void LeFlowLiveEditor::resized()
{
    // header
    accountLabel.setBounds (W - pad - 300 - 78, 18, 300, 22);
    logoutButton.setBounds (W - pad - 70, 16, 70, 26);

    // sign-in screen
    loginTitle.setBounds (pad, 76, 300, 24);
    loginIntro.setBounds (pad, 102, W - pad * 2, 20);
    userCaption.setBounds (pad, 140, 300, 18);
    userEditor.setBounds (pad, 160, W - pad * 2, 34);
    passCaption.setBounds (pad, 206, 300, 18);
    passEditor.setBounds (pad, 226, W - pad * 2, 34);
    loginButton.setBounds (pad, 278, 160, 38);
    loginMessage.setBounds (pad, 326, W - pad * 2, 22);
    registerLink.setBounds (pad, 360, 300, 22);

    // main screen
    licenseLabel.setBounds (pad, 66, W - pad * 2, 22);
    listenersCaption.setBounds (pad, 110, 300, 22);
    searchEditor.setBounds (pad, 136, W - pad * 2, 34);
    allowedRows.setBounds (pad, 178, W - pad * 2, allowedVisibleRows * UserRows::rowHeight + 1);
    hintLabel.setBounds (pad, 178 + allowedVisibleRows * UserRows::rowHeight + 8, W - pad * 2, 30);

    statusLabel.setBounds (pad + 18, 334, 260, 22);
    listenersLabel.setBounds (W - pad - 240, 334, 240, 22);
    messageLabel.setBounds (pad, 360, W - pad * 2, 20);
    linkLabel.setBounds (pad, 388, W - pad * 2, 22);
    startButton.setBounds (pad, 422, 160, 38);
    copyButton.setBounds (pad + 170, 422, 150, 38);
    stopButton.setBounds (pad + 330, 422, 170, 38);

    updateRowLists();
}
