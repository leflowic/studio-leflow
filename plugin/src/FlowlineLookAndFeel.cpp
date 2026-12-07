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
}

juce::Typeface::Ptr FlowlineLookAndFeel::getTypefaceForFont (const juce::Font& f)
{
    // anything that asks for the default font (popup menus, tooltips) gets Satoshi
    if (f.getTypefaceName() == juce::Font::getDefaultSansSerifFontName())
        return f.isBold() ? faces().bold : faces().ui;
    return LookAndFeel_V4::getTypefaceForFont (f);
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

    g.setColour (fill);
    g.fillRoundedRectangle (r, radius);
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
    g.drawFittedText (b.getButtonText(), b.getLocalBounds().reduced (10, 0), juce::Justification::centred, 1);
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
    g.setColour (palette::card);
    g.fillRoundedRectangle (juce::Rectangle<float> (0.0f, 0.0f, (float) w, (float) h).reduced (0.5f), 8.0f);
}

void FlowlineLookAndFeel::drawTextEditorOutline (juce::Graphics& g, int w, int h, juce::TextEditor& e)
{
    const bool focus = e.hasKeyboardFocus (true) && ! e.isReadOnly();
    auto r = juce::Rectangle<float> (0.0f, 0.0f, (float) w, (float) h).reduced (0.5f);
    g.setColour (focus ? palette::oak : palette::border);
    g.drawRoundedRectangle (r, 8.0f, focus ? 1.5f : 1.0f);
}
