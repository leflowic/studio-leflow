"""
Flowline installer and app artwork, generated from the site's brand (studioleflow.com):
anthracite #161718 and oak #c7a175 with the FJ mark. Owner (2026-12-07): minimal and
glassy - only the logo and an oak dash under it, no waveform, no text.

Run:  python -I installer/art/make-art.py <path to the studioleflow repo>
Writes into installer/:
  wizard-*.png        left image on the Welcome / Finished pages (164:314, one file per DPI)
  wizard-small-*.png  top-right image on the other pages (square, transparent)
  flowline.ico        app / installer / uninstaller / VST3 folder icon (16-256 px)
  icon-1024.png       big icon for the plugin build (JUCE ICON_BIG)
There is no text in the pictures, so they only change with the brand.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

SITE = Path(sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\leflo\OneDrive\Documents\studioleflow")
OUT = Path(__file__).resolve().parent.parent  # installer/

BG = (0x16, 0x17, 0x18)
OAK = (0xC7, 0xA1, 0x75)


def logo(width: int) -> Image.Image:
    """The white FJ mark, trimmed to its ink, scaled to `width`."""
    im = Image.open(SITE / "client" / "public" / "leflow-logo-white.png").convert("RGBA")
    im = im.crop(im.getbbox())
    h = round(im.height * width / im.width)
    return im.resize((width, h), Image.LANCZOS)


def wizard_large(scale: float) -> Image.Image:
    """Owner, 2026-12-07: minimal and glassy - only the FJ mark and an oak dash under it.
    Drawn at 164 x 314 units; `scale` px per unit. The "glass": a soft light behind the
    mark, a frosted panel with a hairline rim and a faint sheen across its top half."""
    u = scale
    W, H = round(164 * u), round(314 * u)
    im = Image.new("RGBA", (W, H), BG + (255,))
    cx, cy = W / 2, H * 0.46

    # soft light behind the glass (blurred, very low)
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([cx - 70 * u, cy - 80 * u, cx + 70 * u, cy + 80 * u], fill=(0xF3, 0xF0, 0xED, 20))
    im.alpha_composite(glow.filter(ImageFilter.GaussianBlur(34 * u)))

    # frosted glass panel: slightly lighter fill, hairline rim, sheen on the upper half
    pw, ph, r = 112 * u, 132 * u, 14 * u
    box = [cx - pw / 2, cy - ph / 2, cx + pw / 2, cy + ph / 2]
    panel = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    pd = ImageDraw.Draw(panel)
    pd.rounded_rectangle(box, radius=r, fill=(255, 255, 255, 9), outline=(255, 255, 255, 30), width=max(1, round(0.6 * u)))
    sheen = Image.new("L", (W, H), 0)
    sd = ImageDraw.Draw(sheen)
    for i in range(round(ph / 2)):  # fades from the top edge down to the middle
        a = round(16 * (1 - i / (ph / 2)) ** 1.6)
        sd.line([(box[0], box[1] + i), (box[2], box[1] + i)], fill=a)
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).rounded_rectangle(box, radius=r, fill=255)
    sheen = Image.composite(sheen, Image.new("L", (W, H), 0), mask)
    panel.alpha_composite(Image.merge("RGBA", (*[Image.new("L", (W, H), 255)] * 3, sheen)))
    im.alpha_composite(panel)

    # the mark and the oak dash
    mark = logo(round(56 * u))
    my = round(cy - mark.height / 2 - 7 * u)
    im.alpha_composite(mark, (round(cx - mark.width / 2), my))
    d = ImageDraw.Draw(im)
    dw, dh = 22 * u, max(2, round(2.2 * u))
    dy = my + mark.height + 13 * u
    d.rectangle([cx - dw / 2, dy, cx + dw / 2, dy + dh - 1], fill=OAK + (255,))

    return im.convert("RGB")


def wizard_small(px: int) -> Image.Image:
    """FJ on transparent, sits on the dark header panel."""
    im = Image.new("RGBA", (px, px), (0, 0, 0, 0))
    mark = logo(round(px * 0.62))
    im.paste(mark, ((px - mark.width) // 2, (px - mark.height) // 2 - round(px * 0.04)), mark)
    d = ImageDraw.Draw(im)
    lw = round(px * 0.22)
    y = (px + mark.height) // 2 + round(px * 0.04)
    d.rectangle([(px - lw) // 2, y, (px + lw) // 2, y + max(1, round(px * 0.025))], fill=OAK + (255,))
    return im


def app_icon(px: int) -> Image.Image:
    """The site's icon: anthracite disc, oak ring, white FJ (drawn 4x, then reduced)."""
    s = px * 4
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    pad = s * 0.02
    # small sizes: thicker ring and bigger letters, or they turn to mush at 16-24 px
    ring = s * (0.035 if px >= 64 else 0.055 if px >= 32 else 0.075)
    d.ellipse([pad, pad, s - pad, s - pad], fill=OAK)
    d.ellipse([pad + ring, pad + ring, s - pad - ring, s - pad - ring], fill=(0x22, 0x23, 0x25))
    mark = logo(round(s * (0.52 if px >= 64 else 0.58 if px >= 32 else 0.64)))
    im.paste(mark, ((s - mark.width) // 2, (s - mark.height) // 2), mark)
    return im.resize((px, px), Image.LANCZOS)


def main():
    # Welcome/Finished image: 100% .. 250% DPI
    for name, sc in [("100", 1.0), ("125", 1.25), ("150", 1.5), ("175", 1.75), ("200", 2.0), ("250", 2.5)]:
        wizard_large(sc).save(OUT / f"wizard-{name}.png", optimize=True)
    for name, px in [("100", 55), ("125", 69), ("150", 83), ("175", 96), ("200", 110), ("250", 138)]:
        wizard_small(px).save(OUT / f"wizard-small-{name}.png", optimize=True)

    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    icons = [app_icon(s) for s in sizes]
    icons[-1].save(OUT / "flowline.ico", format="ICO", sizes=[(s, s) for s in sizes], append_images=icons[:-1])
    app_icon(1024).save(OUT / "icon-1024.png", optimize=True)
    print("art written to", OUT)


if __name__ == "__main__":
    main()
