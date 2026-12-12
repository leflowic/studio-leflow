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

    // draw an SVG by its viewBox (not its content bounds: a glyph would get stretched)
    void drawSvg (juce::Graphics& g, juce::Drawable* d, float vbW, float vbH, juce::Rectangle<float> box, float alpha)
    {
        if (d == nullptr)
            return;
        const float sc = juce::jmin (box.getWidth() / vbW, box.getHeight() / vbH);
        const float x = box.getCentreX() - vbW * sc * 0.5f, y = box.getCentreY() - vbH * sc * 0.5f;
        d->draw (g, alpha, juce::AffineTransform::scale (sc).translated (x, y));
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
    setColour (juce::TextButton::textColourOnId, palette::ink);
    setColour (juce::HyperlinkButton::textColourId, palette::oak);
    setColour (juce::ScrollBar::thumbColourId, palette::frame);
    setColour (juce::PopupMenu::backgroundColourId, palette::panel);
    setColour (juce::PopupMenu::textColourId, palette::text);
    setColour (juce::PopupMenu::headerTextColourId, palette::muted);
    setColour (juce::PopupMenu::highlightedBackgroundColourId, palette::hover);
    setColour (juce::PopupMenu::highlightedTextColourId, palette::text);
    setColour (juce::TooltipWindow::backgroundColourId, palette::panel);
    setColour (juce::TooltipWindow::textColourId, palette::text);
    setColour (juce::TooltipWindow::outlineColourId, palette::border);
}

juce::Typeface::Ptr FlowlineLookAndFeel::getTypefaceForFont (const juce::Font& f)
{
    // anything that asks for the default font (popup menus, tooltips) gets Satoshi
    if (f.getTypefaceName() == juce::Font::getDefaultSansSerifFontName())
        return f.isBold() ? faces().bold : faces().ui;
    return LookAndFeel_V4::getTypefaceForFont (f);
}

//==============================================================================
const juce::Image& FlowlineLookAndFeel::image (const juce::String& name)
{
    static std::map<juce::String, juce::Image> cache;
    auto it = cache.find (name);
    if (it != cache.end())
        return it->second;
    juce::Image img;
    if (name == "grain") img = juce::ImageCache::getFromMemory (BinaryData::grain_png, BinaryData::grain_pngSize);
    else if (name == "satin") img = juce::ImageCache::getFromMemory (BinaryData::satin_png, BinaryData::satin_pngSize);
    else if (name == "knob") img = juce::ImageCache::getFromMemory (BinaryData::knob_png, BinaryData::knob_pngSize);
    else if (name == "thumb") img = juce::ImageCache::getFromMemory (BinaryData::thumb_png, BinaryData::thumb_pngSize);
    else if (name == "avatar") img = juce::ImageCache::getFromMemory (BinaryData::avatar_png, BinaryData::avatar_pngSize);
    return cache[name] = img;
}

void FlowlineLookAndFeel::faceplate (juce::Graphics& g, juce::Rectangle<float> r)
{
    g.setColour (palette::bg);
    g.fillRect (r);
    if (image ("grain").isValid())
    {
        g.setTiledImageFill (image ("grain"), 0, 0, 1.0f);
        g.fillRect (r);
    }
}

void FlowlineLookAndFeel::plate (juce::Graphics& g, juce::Rectangle<float> r, float radius)
{
    g.setColour (palette::panel);
    g.fillRoundedRectangle (r, radius);
    g.setColour (palette::border);
    g.drawRoundedRectangle (r.reduced (0.5f), radius, 1.0f);
}

void FlowlineLookAndFeel::well (juce::Graphics& g, juce::Rectangle<float> r, float radius)
{
    g.setColour (palette::inset);
    g.fillRoundedRectangle (r, radius);
    g.setColour (palette::insetEdge);
    g.drawRoundedRectangle (r.reduced (0.5f), radius, 1.0f);
}

void FlowlineLookAndFeel::satin (juce::Graphics& g, const juce::Path& shape, float lift)
{
    juce::Graphics::ScopedSaveState s (g);
    g.reduceClipRegion (shape);
    const auto r = shape.getBounds();
    g.setColour (palette::oak);
    g.fillRect (r);
    if (image ("satin").isValid())
    {
        g.setTiledImageFill (image ("satin"), 0, 0, 1.0f);
        g.fillRect (r);
    }
    // the satin sheen: lighter at the top, a touch darker at the bottom (light from above)
    juce::ColourGradient sheen (juce::Colours::white.withAlpha (0.20f), 0.0f, r.getY(), juce::Colours::black.withAlpha (0.10f), 0.0f, r.getBottom(), false);
    sheen.addColour (0.5, juce::Colours::white.withAlpha (0.04f));
    g.setGradientFill (sheen);
    g.fillRect (r);
    if (lift != 0.0f)
    {
        g.setColour (lift > 0.0f ? juce::Colours::white.withAlpha (lift) : juce::Colours::black.withAlpha (-lift));
        g.fillRect (r);
    }
}

void FlowlineLookAndFeel::lamp (juce::Graphics& g, juce::Rectangle<float> r, juce::Colour c)
{
    // a small flat dot, 7 px whatever box it gets
    auto dot = juce::Rectangle<float> (7.0f, 7.0f).withCentre (r.getCentre());
    g.setColour (c.isTransparent() ? juce::Colour (0xff3a3a3f) : c);
    g.fillEllipse (dot);
}

//==============================================================================
void FlowlineLookAndFeel::drawTooltip (juce::Graphics& g, const juce::String& text, int width, int height)
{
    auto r = juce::Rectangle<float> (0.0f, 0.0f, (float) width, (float) height);
    g.setColour (palette::panel);
    g.fillRoundedRectangle (r, 8.0f);
    g.setColour (palette::border);
    g.drawRoundedRectangle (r.reduced (0.5f), 8.0f, 1.0f);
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

void FlowlineLookAndFeel::drawPopupMenuBackground (juce::Graphics& g, int width, int height)
{
    auto r = juce::Rectangle<float> (0.0f, 0.0f, (float) width, (float) height);
    g.setColour (palette::panel);
    g.fillRect (r);
    g.setColour (palette::border);
    g.drawRect (r, 1.0f);
}

//==============================================================================
void FlowlineLookAndFeel::drawButtonBackground (juce::Graphics& g, juce::Button& b, const juce::Colour&, bool highlighted, bool down)
{
    const auto variant = b.getProperties()["variant"].toString();
    const bool enabled = b.isEnabled();
    auto r = b.getLocalBounds().toFloat().reduced (0.5f);
    const float radius = 8.0f;
    const bool focus = b.hasKeyboardFocus (false);

    if (variant == "ghost")
    {
        if (highlighted && enabled)
        {
            g.setColour (palette::hover);
            g.fillRoundedRectangle (r, radius);
        }
        if (focus)
        {
            g.setColour (palette::oak.withAlpha (0.6f));
            g.drawRoundedRectangle (r.reduced (0.5f), radius, 1.5f);
        }
        return;
    }

    if (variant == "avatar")
    {
        // a champagne disc with the initial, a chevron beside it (the account menu)
        auto disc = juce::Rectangle<float> (r.getX(), r.getCentreY() - 16.0f, 32.0f, 32.0f);
        g.drawImage (image ("avatar"), disc, juce::RectanglePlacement::centred);
        if (highlighted)
        {
            g.setColour (juce::Colours::white.withAlpha (0.08f));
            g.fillEllipse (disc);
        }
        icon (g, "chevron-down", juce::Rectangle<float> (16.0f, 16.0f).withCentre ({ disc.getRight() + 14.0f, r.getCentreY() }),
              highlighted ? palette::text : palette::muted);
        if (focus)
        {
            g.setColour (palette::oak.withAlpha (0.7f));
            g.drawEllipse (disc.expanded (2.5f), 1.5f);
        }
        return;
    }

    const bool lit = variant == "primary" || (variant == "segment" && b.getToggleState());
    const bool pressed = down && enabled;

    if (lit && enabled)
    {
        juce::Path shape;
        shape.addRoundedRectangle (r, radius);
        satin (g, shape, pressed ? -0.12f : highlighted ? 0.08f : 0.0f);
        g.setColour (palette::oakLight.withAlpha (0.55f));                    // a fine bright edge along the top
        g.drawHorizontalLine (juce::roundToInt (r.getY() + 1.0f), r.getX() + radius, r.getRight() - radius);
    }
    else
    {
        g.setColour (! enabled ? (lit ? palette::oak.withAlpha (0.25f) : palette::panel)
                               : pressed ? palette::inset : highlighted ? palette::hover : palette::card);
        g.fillRoundedRectangle (r, radius);
        g.setColour (highlighted && enabled ? palette::frame.brighter (0.25f) : palette::frame);
        g.drawRoundedRectangle (r.reduced (0.5f), radius, 1.0f);
    }

    if (focus)
    {
        g.setColour ((lit ? palette::ink : palette::oak).withAlpha (0.7f));
        g.drawRoundedRectangle (r.reduced (2.5f), radius - 2.0f, 1.5f);
    }
}

juce::Font FlowlineLookAndFeel::getTextButtonFont (juce::TextButton& b, int)
{
    const auto variant = b.getProperties()["variant"].toString();
    if (variant == "segment")
        return fonts::mono (14.5f);
    if (variant == "avatar")
        return fonts::bold (15.0f);
    return variant == "primary" ? fonts::bold (15.0f) : fonts::medium (14.5f);
}

void FlowlineLookAndFeel::drawButtonText (juce::Graphics& g, juce::TextButton& b, bool, bool)
{
    const auto variant = b.getProperties()["variant"].toString();
    const bool lit = variant == "primary" || (variant == "segment" && b.getToggleState());
    auto area = b.getLocalBounds();

    if (variant == "avatar")
    {
        g.setColour (palette::ink);
        g.setFont (getTextButtonFont (b, b.getHeight()));
        g.drawText (b.getButtonText(), juce::Rectangle<int> (1, b.getHeight() / 2 - 16, 32, 32), juce::Justification::centred);
        return;
    }

    juce::Colour c = lit ? palette::ink : variant == "ghost" ? palette::muted : palette::text;
    if (variant == "ghost" && b.isMouseOver())
        c = palette::text;
    if (! b.isEnabled())
        c = lit ? palette::ink.withAlpha (0.6f) : palette::faint;
    g.setColour (c);
    g.setFont (getTextButtonFont (b, b.getHeight()));

    // "icon" property: a small glyph before the label
    const auto icon = b.getProperties()["icon"].toString();
    const auto text = b.getButtonText();
    if (icon.isNotEmpty())
    {
        const int tw = juce::GlyphArrangement::getStringWidthInt (g.getCurrentFont(), text);
        const int total = 16 + 10 + tw;
        int x = area.getCentreX() - total / 2;
        FlowlineLookAndFeel::icon (g, icon, juce::Rectangle<float> ((float) x, (float) area.getCentreY() - 8.0f, 16.0f, 16.0f), c);
        g.drawText (text, x + 26, area.getY(), tw + 4, area.getHeight(), juce::Justification::centredLeft);
        return;
    }
    g.drawFittedText (text, area.reduced (10, 0), juce::Justification::centred, 1);
}

// a switch (track + satin thumb), then the label
void FlowlineLookAndFeel::drawToggleButton (juce::Graphics& g, juce::ToggleButton& b, bool highlighted, bool)
{
    const bool on = b.getToggleState(), enabled = b.isEnabled();
    const float tw = 40.0f, th = 22.0f;
    auto track = juce::Rectangle<float> (1.0f, (b.getHeight() - th) * 0.5f, tw, th);
    juce::Path shape;
    shape.addRoundedRectangle (track, th * 0.5f);
    if (on && enabled)
    {
        satin (g, shape, -0.32f);
    }
    else
    {
        g.setColour (highlighted && enabled ? palette::hover : palette::card);
        g.fillPath (shape);
        g.setColour (palette::frame);
        g.strokePath (shape, juce::PathStrokeType (1.0f));
    }
    auto thumb = juce::Rectangle<float> (th - 4.0f, th - 4.0f).withCentre ({ on ? track.getRight() - th * 0.5f : track.getX() + th * 0.5f, track.getCentreY() });
    if (on && enabled)
        g.drawImage (image ("thumb"), thumb.expanded (1.0f), juce::RectanglePlacement::centred);
    else
    {
        g.setColour (enabled ? palette::muted.withAlpha (0.75f) : palette::faint.withAlpha (0.5f));
        g.fillEllipse (thumb.reduced (1.0f));
    }

    g.setColour (enabled ? palette::text : palette::faint);
    g.setFont (fonts::medium (14.5f));
    const int tx = (int) track.getRight() + 12;
    g.drawText (b.getButtonText(), juce::Rectangle<int> (tx, 0, b.getWidth() - tx, b.getHeight()), juce::Justification::centredLeft);
    if (b.hasKeyboardFocus (false))
    {
        g.setColour (palette::oak.withAlpha (0.6f));
        g.drawRoundedRectangle (track.expanded (2.5f), th * 0.5f + 2.5f, 1.5f);
    }
}

// the precision knob: a ring of ticks (lit up to the value), the satin top, an engraved pointer
void FlowlineLookAndFeel::drawRotarySlider (juce::Graphics& g, int x, int y, int w, int h, float pos, float start, float end, juce::Slider& s)
{
    const float size = (float) juce::jmin (w, h);
    auto box = juce::Rectangle<float> (size, size).withCentre (juce::Rectangle<float> ((float) x, (float) y, (float) w, (float) h).getCentre());
    const auto c = box.getCentre();
    const float R = size * 0.5f;
    const bool enabled = s.isEnabled();
    const float angle = start + pos * (end - start);

    constexpr int ticks = 25;
    for (int i = 0; i < ticks; ++i)
    {
        const float a = start + (end - start) * (float) i / (float) (ticks - 1);
        const bool litTick = enabled && (float) i / (float) (ticks - 1) <= pos + 0.001f;
        const float r0 = R - (i % 6 == 0 ? 7.0f : 5.0f), r1 = R - 1.0f;
        g.setColour (litTick ? palette::oakLight : palette::frame);
        g.drawLine (c.x + r0 * std::sin (a), c.y - r0 * std::cos (a), c.x + r1 * std::sin (a), c.y - r1 * std::cos (a), 1.3f);
    }

    auto top = juce::Rectangle<float> (size * 0.72f, size * 0.72f).withCentre (c);
    g.setOpacity (enabled ? 1.0f : 0.45f);
    g.drawImage (image ("knob"), top, juce::RectanglePlacement::centred);
    g.setOpacity (1.0f);
    const float tr = top.getWidth() * 0.5f;
    auto at = [&] (float rr) { return c + juce::Point<float> (rr * std::sin (angle), -rr * std::cos (angle)); };
    g.setColour (palette::ink.withAlpha (enabled ? 0.85f : 0.4f));
    g.drawLine (juce::Line<float> (at (tr * 0.30f), at (tr * 0.78f)), 2.4f);

    if (s.hasKeyboardFocus (false))
    {
        g.setColour (palette::oak.withAlpha (0.6f));
        g.drawEllipse (top.expanded (3.0f), 1.5f);
    }
}

void FlowlineLookAndFeel::fillTextEditorBackground (juce::Graphics& g, int w, int h, juce::TextEditor& e)
{
    well (g, juce::Rectangle<float> (0.0f, 0.0f, (float) w, (float) h).reduced (0.5f), 8.0f);
    const auto name = e.getProperties()["icon"].toString();
    if (name.isNotEmpty())
        icon (g, name, juce::Rectangle<float> (14.0f, (float) h * 0.5f - 9.0f, 18.0f, 18.0f), palette::faint);
}

void FlowlineLookAndFeel::icon (juce::Graphics& g, const juce::String& name, juce::Rectangle<float> box, juce::Colour colour)
{
    static std::map<juce::String, std::unique_ptr<juce::Drawable>> icons;
    auto it = icons.find (name);
    if (it == icons.end())
    {
        const char* data = nullptr;
        int size = 0;
        if (name == "copy") { data = BinaryData::iconcopy_svg; size = BinaryData::iconcopy_svgSize; }
        else if (name == "stop") { data = BinaryData::iconstop_svg; size = BinaryData::iconstop_svgSize; }
        else if (name == "play") { data = BinaryData::iconplay_svg; size = BinaryData::iconplay_svgSize; }
        else if (name == "send") { data = BinaryData::iconsend_svg; size = BinaryData::iconsend_svgSize; }
        else if (name == "chevron-down") { data = BinaryData::iconchevrondown_svg; size = BinaryData::iconchevrondown_svgSize; }
        else if (name == "comment") { data = BinaryData::iconcomment_svg; size = BinaryData::iconcomment_svgSize; }
        else if (name == "search") { data = BinaryData::iconsearch_svg; size = BinaryData::iconsearch_svgSize; }
        it = icons.emplace (name, data != nullptr ? juce::Drawable::createFromImageData (data, (size_t) size) : nullptr).first;
    }
    if (it->second == nullptr)
        return;
    // the kit draws in #EFD1A4: recolour a copy for this use
    auto d = it->second->createCopy();
    d->replaceColour (juce::Colour (0xffefd1a4), colour);
    drawSvg (g, d.get(), 24.0f, 24.0f, box, 1.0f);
}

void FlowlineLookAndFeel::drawTextEditorOutline (juce::Graphics& g, int w, int h, juce::TextEditor& e)
{
    if (! (e.hasKeyboardFocus (true) && ! e.isReadOnly()))
        return;
    g.setColour (palette::oak);
    g.drawRoundedRectangle (juce::Rectangle<float> (0.0f, 0.0f, (float) w, (float) h).reduced (0.75f), 8.0f, 1.2f);
}
