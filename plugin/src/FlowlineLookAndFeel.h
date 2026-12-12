#pragma once

#include <juce_gui_basics/juce_gui_basics.h>

// Flowline's "digital luxury" skin (0.8): matte deep black, sections split by hairlines, satin champagne
// only on what matters (the main action, the chosen quality, Send, the knob, the avatar, switch thumbs, lit meter
// segments), tiny lamps for state. No glow, no glass, no gradients in the background.
// Fonts stay the site's: Clash Display for the title, Satoshi for the UI, Geist Mono for numbers.
namespace palette
{
    const juce::Colour bg { 0xff0e0e0f };       // the base
    const juce::Colour panel { 0xff151517 };    // a lifted surface (cards, menus)
    const juce::Colour card { 0xff1a1a1d };
    const juce::Colour hover { 0xff1f1f23 };
    const juce::Colour border { 0xff2a2a2d };   // hairlines
    const juce::Colour frame { 0xff3a3a3f };    // control edges
    const juce::Colour inset { 0xff121214 };    // fields, lists
    const juce::Colour insetEdge { 0xff2a2a2d };
    const juce::Colour text { 0xfff4f1eb };
    const juce::Colour muted { 0xffaaa49b };
    const juce::Colour faint { 0xff77716a };
    const juce::Colour oak { 0xffc49b70 };      // champagne
    const juce::Colour oakLight { 0xffefd1a4 };
    const juce::Colour oakDark { 0xff98734e };
    const juce::Colour ink { 0xff1a140e };      // text on champagne
    const juce::Colour amber { 0xffe9a23b };
    const juce::Colour green { 0xff62db85 };    // live
    const juce::Colour red { 0xffe5534b };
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

    // button "variant" property: "primary" (satin champagne), "secondary" (dark, hairline), "ghost" (text only),
    // "segment" (dark, champagne when on), "avatar" (round, champagne, with a chevron)
    static void setVariant (juce::Button& b, const juce::String& variant) { b.getProperties().set ("variant", variant); }

    void drawButtonBackground (juce::Graphics&, juce::Button&, const juce::Colour&, bool highlighted, bool down) override;
    void drawButtonText (juce::Graphics&, juce::TextButton&, bool highlighted, bool down) override;
    juce::Font getTextButtonFont (juce::TextButton&, int buttonHeight) override;

    void drawToggleButton (juce::Graphics&, juce::ToggleButton&, bool highlighted, bool down) override;
    void drawRotarySlider (juce::Graphics&, int x, int y, int w, int h, float pos, float start, float end, juce::Slider&) override;

    void fillTextEditorBackground (juce::Graphics&, int w, int h, juce::TextEditor&) override;
    void drawTextEditorOutline (juce::Graphics&, int w, int h, juce::TextEditor&) override;

    juce::Typeface::Ptr getTypefaceForFont (const juce::Font&) override;

    void drawTooltip (juce::Graphics&, const juce::String& text, int width, int height) override;
    juce::Rectangle<int> getTooltipBounds (const juce::String& text, juce::Point<int> screenPos, juce::Rectangle<int> parentArea) override;

    void drawPopupMenuBackground (juce::Graphics&, int width, int height) override;

    // surfaces, shared with the editor
    /** The base: matte black with a faint grain. */
    static void faceplate (juce::Graphics&, juce::Rectangle<float> r);
    /** A lifted card (sign-in screen): panel colour, one hairline. */
    static void plate (juce::Graphics&, juce::Rectangle<float> r, float radius = 12.0f);
    /** A field: fields, lists. */
    static void well (juce::Graphics&, juce::Rectangle<float> r, float radius = 8.0f);
    /** Satin champagne metal filling a shape. lift: + lighter (hover), - darker (pressed). */
    static void satin (juce::Graphics&, const juce::Path& shape, float lift = 0.0f);
    /** A small round lamp: dim when colour is transparent. */
    static void lamp (juce::Graphics&, juce::Rectangle<float> r, juce::Colour colour);
    /** A 24 px line icon (copy, stop, play, send, chevron-down, comment, search), recoloured. */
    static void icon (juce::Graphics&, const juce::String& name, juce::Rectangle<float> box, juce::Colour colour);
    /** The kit's images: knob, thumb, avatar. */
    static const juce::Image& image (const juce::String& name);
};
