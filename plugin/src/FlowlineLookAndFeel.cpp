#include "FlowlineLookAndFeel.h"
#include "BinaryData.h"

namespace
{
    juce::Typeface::Ptr load (const void* data, int size)
    {
        return juce::Typeface::createSystemTypefaceFor (data, (size_t) size);
    }

    struct Faces
    {
        juce::Typeface::Ptr display = load (BinaryData::ClashDisplaySemibold_ttf, BinaryData::ClashDisplaySemibold_ttfSize);
        juce::Typeface::Ptr ui = load (BinaryData::SatoshiRegular_ttf, BinaryData::SatoshiRegular_ttfSize);
        juce::Typeface::Ptr medium = load (BinaryData::SatoshiMedium_ttf, BinaryData::SatoshiMedium_ttfSize);
        juce::Typeface::Ptr bold = load (BinaryData::SatoshiBold_ttf, BinaryData::SatoshiBold_ttfSize);
        juce::Typeface::Ptr mono = load (BinaryData::GeistMonoRegular_ttf, BinaryData::GeistMonoRegular_ttfSize);
    };

    Faces& faces()
    {
        static Faces f;
        return f;
    }

    juce::Font make (juce::Typeface::Ptr face, float size)
    {
        return juce::Font (juce::FontOptions (face).withHeight (size));
    }
}

namespace fonts
{
    juce::Font display (float size) { return make (faces().display, size); }
    juce::Font ui (float size) { return make (faces().ui, size); }
    juce::Font medium (float size) { return make (faces().medium, size); }
    juce::Font bold (float size) { return make (faces().bold, size); }
    juce::Font mono (float size) { return make (faces().mono, size); }
}

FlowlineLookAndFeel::FlowlineLookAndFeel()
{
    setColour (juce::ResizableWindow::backgroundColourId, palette::bg);
    setColour (juce::Label::textColourId, palette::text);
    setColour (juce::TextEditor::textColourId, palette::text);
    setColour (juce::TextEditor::highlightColourId, palette::oak.withAlpha (0.35f));
    setColour (juce::TextEditor::highlightedTextColourId, palette::text);
    setColour (juce::CaretComponent::caretColourId, palette::oak);
    setColour (juce::TextButton::textColourOffId, palette::text);
    setColour (juce::TextButton::textColourOnId, palette::bg);
    setColour (juce::HyperlinkButton::textColourId, palette::oak);
    setColour (juce::ScrollBar::thumbColourId, palette::border);
    setColour (juce::PopupMenu::backgroundColourId, palette::card);
    setColour (juce::PopupMenu::textColourId, palette::text);
    setColour (juce::PopupMenu::highlightedBackgroundColourId, palette::hover);
    setColour (juce::PopupMenu::highlightedTextColourId, palette::text);
    setColour (juce::TooltipWindow::backgroundColourId, palette::card);
    setColour (juce::TooltipWindow::textColourId, palette::text);
    setColour (juce::TooltipWindow::outlineColourId, palette::border);
    setColour (juce::ResizableWindow::backgroundColourId, palette::bg);
}

juce::Typeface::Ptr FlowlineLookAndFeel::getTypefaceForFont (const juce::Font& f)
{
    // anything that asks for the default font (popup menus, tooltips) gets Satoshi
    if (f.getTypefaceName() == juce::Font::getDefaultSansSerifFontName())
        return f.isBold() ? faces().bold : faces().ui;
    return LookAndFeel_V4::getTypefaceForFont (f);
}

juce::Path FlowlineLookAndFeel::angular (juce::Rectangle<float> r)
{
    const float c = 3.0f, s = juce::jmin (12.0f, r.getHeight() * 0.28f);
    juce::Path p;
    p.startNewSubPath (r.getX() + c, r.getY());
    p.lineTo (r.getRight() - c, r.getY());
    p.quadraticTo (r.getRight(), r.getY(), r.getRight() - 0.6f, r.getY() + c);
    p.lineTo (r.getRight() - s + 0.6f, r.getBottom() - c);
    p.quadraticTo (r.getRight() - s, r.getBottom(), r.getRight() - s - c, r.getBottom());
    p.lineTo (r.getX() + c, r.getBottom());
    p.quadraticTo (r.getX(), r.getBottom(), r.getX(), r.getBottom() - c);
    p.lineTo (r.getX(), r.getY() + c);
    p.quadraticTo (r.getX(), r.getY(), r.getX() + c, r.getY());
    p.closeSubPath();
    return p;
}

void FlowlineLookAndFeel::sheen (juce::Graphics& g, juce::Rectangle<float> r, float radius)
{
    g.setColour (juce::Colours::white.withAlpha (0.045f));
    g.drawHorizontalLine (juce::roundToInt (r.getY() + 1.0f), r.getX() + radius, r.getRight() - radius);
}

void FlowlineLookAndFeel::drawTooltip (juce::Graphics& g, const juce::String& text, int width, int height)
{
    auto r = juce::Rectangle<float> (0.0f, 0.0f, (float) width, (float) height);
    g.setColour (palette::card);
    g.fillRoundedRectangle (r, 6.0f);
    g.setColour (palette::border);
    g.drawRoundedRectangle (r.reduced (0.5f), 6.0f, 1.0f);
    sheen (g, r, 6.0f);
    juce::AttributedString s;
    s.setJustification (juce::Justification::topLeft);
    s.append (text, fonts::ui (13.0f), palette::text);
    s.setLineSpacing (2.0f);
    juce::TextLayout layout;
    layout.createLayout (s, (float) width - 24.0f);
    layout.draw (g, r.reduced (12.0f, 9.0f));
}

juce::Rectangle<int> FlowlineLookAndFeel::getTooltipBounds (const juce::String& text, juce::Point<int> pos, juce::Rectangle<int> area)
{
    juce::AttributedString s;
    s.append (text, fonts::ui (13.0f), palette::text);
    s.setLineSpacing (2.0f);
    juce::TextLayout layout;
    layout.createLayout (s, 296.0f);
    const int w = (int) std::ceil (layout.getWidth()) + 24, h = (int) std::ceil (layout.getHeight()) + 18;
    return juce::Rectangle<int> (pos.x > area.getCentreX() ? pos.x - w - 12 : pos.x + 12,
                                 pos.y > area.getCentreY() ? pos.y - h - 8 : pos.y + 18, w, h)
        .constrainedWithin (area);
}

void FlowlineLookAndFeel::drawButtonBackground (juce::Graphics& g, juce::Button& b, const juce::Colour&, bool highlighted, bool down)
{
    const auto variant = b.getProperties()["variant"].toString();
    auto r = b.getLocalBounds().toFloat().reduced (0.5f);
    const float radius = 8.0f;
    const bool enabled = b.isEnabled();

    juce::Colour fill, outline;
    if (variant == "primary")
    {
        fill = down ? palette::oakDark : highlighted ? palette::oak.brighter (0.08f) : palette::oak;
        if (! enabled)
            fill = palette::oak.withAlpha (0.25f);
    }
    else if (variant == "ghost")
    {
        fill = highlighted && enabled ? palette::hover : juce::Colours::transparentBlack;
    }
    else if (variant == "segment")
    {
        const bool on = b.getToggleState();
        fill = on ? palette::oak : highlighted ? palette::hover : palette::card;
        outline = on ? palette::oak : palette::border;
    }
    else // secondary
    {
        fill = down ? palette::hover.brighter (0.05f) : highlighted && enabled ? palette::hover : palette::card;
        outline = palette::border;
    }

    if (variant == "primary")
    {
        // the brand's angular CTA (same as the site's filled buttons)
        const auto shape = angular (r);
        g.setColour (fill);
        g.fillPath (shape);
        if (b.hasKeyboardFocus (false))
        {
            g.setColour (palette::text.withAlpha (0.7f));
            g.strokePath (angular (r.reduced (1.5f)), juce::PathStrokeType (1.5f));
        }
        return;
    }

    g.setColour (fill);
    g.fillRoundedRectangle (r, radius);
    if (variant != "ghost" && enabled && ! b.getToggleState())
        sheen (g, r, radius);
    if (! outline.isTransparent())
    {
        g.setColour (enabled ? outline : outline.withAlpha (0.5f));
        g.drawRoundedRectangle (r, radius, 1.0f);
    }
    if (b.hasKeyboardFocus (false))
    {
        g.setColour (palette::oak.withAlpha (0.6f));
        g.drawRoundedRectangle (r.reduced (1.0f), radius, 2.0f);
    }
}

juce::Font FlowlineLookAndFeel::getTextButtonFont (juce::TextButton& b, int)
{
    const auto variant = b.getProperties()["variant"].toString();
    if (variant == "segment")
        return fonts::mono (12.5f);
    return variant == "primary" ? fonts::bold (14.0f) : fonts::medium (14.0f);
}

void FlowlineLookAndFeel::drawButtonText (juce::Graphics& g, juce::TextButton& b, bool, bool)
{
    const auto variant = b.getProperties()["variant"].toString();
    const bool on = variant == "segment" && b.getToggleState();
    juce::Colour c = variant == "primary" || on ? palette::bg : variant == "ghost" ? palette::muted : palette::text;
    if (variant == "ghost" && b.isMouseOver())
        c = palette::text;
    if (! b.isEnabled())
        c = variant == "primary" ? palette::bg.withAlpha (0.7f) : palette::faint;
    g.setColour (c);
    g.setFont (getTextButtonFont (b, b.getHeight()));
    auto area = b.getLocalBounds().reduced (10, 0);
    if (variant == "primary")
        area.removeFromRight (juce::jmin (12, juce::roundToInt (b.getHeight() * 0.28f)) / 2 + 1); // centred on the slanted shape
    g.drawFittedText (b.getButtonText(), area, juce::Justification::centred, 1);
}

// a switch: track + knob, label to the right
void FlowlineLookAndFeel::drawToggleButton (juce::Graphics& g, juce::ToggleButton& b, bool highlighted, bool)
{
    const bool on = b.getToggleState();
    auto track = juce::Rectangle<float> (0.0f, (b.getHeight() - 20) * 0.5f, 36.0f, 20.0f);
    g.setColour (on ? palette::oak : (highlighted ? palette::hover : palette::card));
    g.fillRoundedRectangle (track, 10.0f);
    if (! on)
    {
        g.setColour (palette::border);
        g.drawRoundedRectangle (track.reduced (0.5f), 10.0f, 1.0f);
    }
    const float knobX = on ? track.getRight() - 18.0f : track.getX() + 2.0f;
    g.setColour (on ? palette::bg : palette::muted);
    g.fillEllipse (knobX, track.getY() + 2.0f, 16.0f, 16.0f);

    g.setColour (b.isEnabled() ? palette::text : palette::faint);
    g.setFont (fonts::medium (14.0f));
    g.drawText (b.getButtonText(), juce::Rectangle<int> (46, 0, b.getWidth() - 46, b.getHeight()), juce::Justification::centredLeft);
}

void FlowlineLookAndFeel::fillTextEditorBackground (juce::Graphics& g, int w, int h, juce::TextEditor&)
{
    // fields sit a step DOWN from the surface (darker), buttons a step up
    g.setColour (palette::bg.darker (0.25f));
    g.fillRoundedRectangle (juce::Rectangle<float> (0.0f, 0.0f, (float) w, (float) h).reduced (0.5f), 8.0f);
}

void FlowlineLookAndFeel::drawTextEditorOutline (juce::Graphics& g, int w, int h, juce::TextEditor& e)
{
    const bool focus = e.hasKeyboardFocus (true) && ! e.isReadOnly();
    auto r = juce::Rectangle<float> (0.0f, 0.0f, (float) w, (float) h).reduced (0.5f);
    g.setColour (focus ? palette::oak : palette::border);
    g.drawRoundedRectangle (r, 8.0f, focus ? 1.5f : 1.0f);
}
