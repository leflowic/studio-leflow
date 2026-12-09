#pragma once

#include <juce_gui_basics/juce_gui_basics.h>

// Studio LeFlow look for the plugin: anthracite + natural oak, the site's
// fonts (Clash Display for the title, Satoshi for the UI, Geist Mono for
// numbers), 8 px radii, no shadows or gradients. Same tokens as index.css.
namespace palette
{
    const juce::Colour bg { 0xff161718 };      // anthracite
    const juce::Colour panel { 0xff1c1e1f };   // a step lighter
    const juce::Colour card { 0xff222426 };
    const juce::Colour hover { 0xff2a2d2f };
    const juce::Colour border { 0xff323538 };
    const juce::Colour text { 0xfff1efeb };
    const juce::Colour muted { 0xffa3a19c };
    const juce::Colour faint { 0xff6f6d69 };
    const juce::Colour oak { 0xffc9a27a };
    const juce::Colour oakDark { 0xffb58d64 };
    const juce::Colour amber { 0xfff59e0b };
    const juce::Colour green { 0xff4ade80 };
    const juce::Colour red { 0xfff87171 };
}

namespace fonts
{
    juce::Font display (float size);  // Clash Display Semibold
    juce::Font ui (float size);       // Satoshi Regular
    juce::Font medium (float size);   // Satoshi Medium
    juce::Font bold (float size);     // Satoshi Bold
    juce::Font mono (float size);     // Geist Mono
}

class FlowlineLookAndFeel : public juce::LookAndFeel_V4
{
public:
    FlowlineLookAndFeel();

    // button "variant" property: "primary" (oak), "secondary" (card), "ghost" (text only), "segment"
    static void setVariant (juce::Button& b, const juce::String& variant) { b.getProperties().set ("variant", variant); }

    void drawButtonBackground (juce::Graphics&, juce::Button&, const juce::Colour&, bool highlighted, bool down) override;
    void drawButtonText (juce::Graphics&, juce::TextButton&, bool highlighted, bool down) override;
    juce::Font getTextButtonFont (juce::TextButton&, int buttonHeight) override;

    void drawToggleButton (juce::Graphics&, juce::ToggleButton&, bool highlighted, bool down) override;

    void fillTextEditorBackground (juce::Graphics&, int w, int h, juce::TextEditor&) override;
    void drawTextEditorOutline (juce::Graphics&, int w, int h, juce::TextEditor&) override;

    juce::Typeface::Ptr getTypefaceForFont (const juce::Font&) override;

    void drawTooltip (juce::Graphics&, const juce::String& text, int width, int height) override;
    juce::Rectangle<int> getTooltipBounds (const juce::String& text, juce::Point<int> screenPos, juce::Rectangle<int> parentArea) override;

    /** The site's angular CTA: 3 px corners, the logo's slanted right edge. */
    static juce::Path angular (juce::Rectangle<float> r);
    /** A hairline of light along a panel's top edge: reads as a machined surface, not a shadow. */
    static void sheen (juce::Graphics&, juce::Rectangle<float> r, float radius);
};
