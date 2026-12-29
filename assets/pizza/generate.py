#!/usr/bin/env python3
"""Draws the pizzaTUI mark. Needs only Pillow: `python3 assets/pizza/generate.py`.

One geometry makes every output: the SVG sources here and the placeholder icons that
replace the upstream artwork across the repository. Run it from anywhere.
"""

import math
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent

# The box every inline copy of the mark is drawn in.
BOX = (15.5309, 37.0, 94.3941, 56.96)
CX, CY = BOX[0] + BOX[2] / 2, BOX[1] + BOX[3] / 2

CRUST, SAUCE, CHEESE = "#B8692E", "#D23B2A", "#F9C74A"
PEPPERONI, BASIL = "#C22F24", "#3F8F3A"
CHARCOAL = "#1D1512"


# --- geometry: a shape is a list of ("M"|"L"|"C", points...) commands, closed at the end ---

CRUST_SHAPE = [
    ("M", (26.2, 48.6)),
    ("C", (36, 40.6), (49, 37), (CX, 37)),
    ("C", (76.456, 37), (89.456, 40.6), (99.256, 48.6)),
    ("C", (101.656, 50.6), (101.956, 54), (99.956, 56.2)),
    ("C", (98.156, 58.2), (95.156, 58.4), (92.956, 56.9)),
    ("C", (84.056, 51), (73.656, 48.4), (CX, 48.4)),
    ("C", (51.8, 48.4), (41.4, 51), (32.5, 56.9)),
    ("C", (30.3, 58.4), (27.3, 58.2), (25.5, 56.2)),
    ("C", (23.5, 54), (23.8, 50.6), (26.2, 48.6)),
]


def slice_shape(top):
    """The wedge under the crust; `top` moves its upper edge down."""
    return [
        ("M", (36.6, 58.2 + top)),
        ("C", (44.6, 53.4 + top), (53.4, 51.2 + top), (CX, 51.2 + top)),
        ("C", (72.056, 51.2 + top), (80.856, 53.4 + top), (88.856, 58.2 + top)),
        ("C", (90.4, 59.2 + top), (90.6, 60.4 + top), (89.4, 62 + top)),
        ("L", (66.4, 92.1)),
        ("C", (64.5, 94.58), (60.956, 94.58), (59.056, 92.1)),
        ("L", (36.056, 62 + top)),
        ("C", (34.856, 60.4 + top), (35.056, 59.2 + top), (36.6, 58.2 + top)),
    ]


def circle(x, y, r):
    """Counter-clockwise, so it cuts a hole in the clockwise slice under the nonzero rule."""
    k = r * 0.5523
    return [
        ("M", (x + r, y)),
        ("C", (x + r, y - k), (x + k, y - r), (x, y - r)),
        ("C", (x - k, y - r), (x - r, y - k), (x - r, y)),
        ("C", (x - r, y + k), (x - k, y + r), (x, y + r)),
        ("C", (x + k, y + r), (x + r, y + k), (x + r, y)),
    ]


def leaf(x, y, length, width, degrees):
    a = math.radians(degrees)

    def at(u, v):
        return (x + u * math.cos(a) - v * math.sin(a), y + u * math.sin(a) + v * math.cos(a))

    h, w = length / 2, width * 0.68
    return [
        ("M", at(-h, 0)),
        ("C", at(-h * 0.45, w), at(h * 0.45, w), at(h, 0)),
        ("C", at(h * 0.45, -w), at(-h * 0.45, -w), at(-h, 0)),
    ]


PEPPERONIS = [circle(50.6, 64, 5.3), circle(76.4, 63.4, 5.3), circle(64.6, 80.6, 4.7)]
LEAF = leaf(63.2, 66.6, 13.5, 6.6, -32)

# (colour, shape), painted in order.
COLOR = [
    (SAUCE, slice_shape(-4)),
    (CHEESE, slice_shape(1.4)),
    (CRUST, CRUST_SHAPE),
    *[(PEPPERONI, p) for p in PEPPERONIS],
    (BASIL, LEAF),
]
# Under about 24 pixels the leaf turns to mud, so small icons use fewer, larger toppings.
COLOR_SMALL = [
    *COLOR[:3],
    *[(PEPPERONI, c) for c in (circle(51.4, 65, 6.4), circle(73.8, 65, 6.4), circle(62.7, 80, 5.2))],
]
MONO = [CRUST_SHAPE, slice_shape(0), *PEPPERONIS, LEAF]


def num(v):
    return f"{v:.3f}".rstrip("0").rstrip(".")


def path_data(shapes):
    return "".join(
        "".join(c[0] + " ".join(f"{num(x)} {num(y)}" for x, y in c[1:]) for c in s) + "Z"
        for s in shapes
    )


def flatten(shape):
    pts = []
    for cmd, *p in shape:
        if cmd in "ML":
            pts.append(p[0])
            continue
        a, (b, c, d) = pts[-1], p
        for i in range(1, 25):
            t = i / 24
            u = 1 - t
            pts.append(
                tuple(
                    u**3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t**3 * d[k]
                    for k in (0, 1)
                )
            )
    return pts


# --- raster ---

def coverage(size, polygon_sets):
    """An antialiased mask: later sets with value 0 cut holes."""
    ss = 8 if max(size) <= 600 else 3
    mask = Image.new("L", (size[0] * ss, size[1] * ss))
    draw = ImageDraw.Draw(mask)
    for value, pts in polygon_sets:
        draw.polygon([(x * ss, y * ss) for x, y in pts], fill=value)
    return mask.resize(size, Image.Resampling.BOX)


def placer(cx, cy, width):
    s = width / (99.956 - 25.5)
    return lambda shape: [((x - CX) * s + cx, (y - CY) * s + cy) for x, y in flatten(shape)]


def paint_color(im, cx, cy, width):
    place = placer(cx, cy, width)
    for color, shape in COLOR if width >= 24 else COLOR_SMALL:
        layer = Image.new("RGBA", im.size, color)
        layer.putalpha(coverage(im.size, [(255, place(shape))]))
        im.alpha_composite(layer)
    return im


def mono(size, cx, cy, width, color="#FFFFFF"):
    place = placer(cx, cy, width)
    sets = [(255 if i < 2 else 0, place(s)) for i, s in enumerate(MONO)]
    im = Image.new("RGBA", size, color)
    im.putalpha(coverage(size, sets))
    return im


def gradient(size, top, bottom):
    ends = [Image.new("RGBA", size, c) for c in (bottom, top)]
    return Image.composite(*ends, Image.linear_gradient("L").resize(size))


CHANNELS = {
    "prod": ("#2A1E19", CHARCOAL),
    "dev": ("#2F7A3C", "#123D1F"),
    "nightly": ("#0B1838", "#3A1A5E"),
}


def tile(px, channel, inset=0.0, radius=0.225):
    """A rounded app icon; `inset` is the clear margin as a share of the size."""
    ss = 8 if px <= 256 else 3
    big = Image.new("L", (px * ss, px * ss))
    m = inset * px * ss
    ImageDraw.Draw(big).rounded_rectangle(
        (m, m, px * ss - 1 - m, px * ss - 1 - m), radius * (px * ss - 2 * m), fill=255
    )
    im = gradient((px, px), *CHANNELS[channel])
    im.putalpha(big.resize((px, px), Image.Resampling.BOX))
    share = 0.86 if px <= 32 else 0.76
    return paint_color(im, px / 2, px * 0.51, px * (1 - 2 * inset) * share)


def placeholder(size):
    """Stands in for upstream artwork and screenshots."""
    im = gradient(size, "#33241D", CHARCOAL)
    return paint_color(im, size[0] / 2, size[1] / 2, min(size) * 0.42).convert("RGB")


# --- outputs ---

def save(im, name, **options):
    im.save(ROOT / name, **options)


def save_ico(channel, name, **kw):
    sizes = [16, 24, 32, 48, 64, 128, 256]
    ims = [tile(s, channel, **kw) for s in sizes]
    ims[-1].save(ROOT / name, sizes=[(s, s) for s in sizes], append_images=ims[:-1])


def write_svgs():
    color = "\n".join(f'  <path fill="{c}" d="{path_data([s])}"/>' for c, s in COLOR)
    view = " ".join(map(str, BOX))
    (HERE / "mark.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}">\n{color}\n</svg>\n'
    )
    (HERE / "mark-mono.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}" fill="currentColor">'
        f'<path d="{path_data(MONO)}"/></svg>\n'
    )
    # Icon Composer layers and the square logo are 128 units wide.
    head = '<svg width="128" height="128" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg">'
    group = f'<g transform="translate({num(64 - CX * 1.22)} {num(65 - CY * 1.22)}) scale(1.22)">\n{color}\n</g>'
    for icon in ("assets/dev", "assets/nightly", "assets/prod"):
        (ROOT / icon / "app-icon.icon/Assets/text.svg").write_text(f"{head}\n{group}\n</svg>\n")
    (ROOT / "apps/mobile-nitro/ios/ReactNitro/AppIcon.icon/Assets/text.svg").write_text(
        f"{head}\n{group}\n</svg>\n"
    )
    (ROOT / "assets/prod/logo.svg").write_text(
        f'{head}\n<rect width="128" height="128" rx="10" fill="{CHARCOAL}"/>\n{group}\n</svg>\n'
    )


def write_icons():
    for channel, folder, base, web in (
        ("dev", "assets/dev", "blueprint", "blueprint"),
        ("nightly", "assets/nightly", "nightly", "nightly"),
        ("prod", "assets/prod", "black", "t3-black"),
    ):
        for kind in ("ios", "universal"):
            save(tile(1024, channel), f"{folder}/{base}-{kind}-1024.png", optimize=True)
        save(tile(1024, channel, inset=100 / 1024), f"{folder}/{base}-macos-1024.png", optimize=True)
        for px, name in (
            (180, "apple-touch-180"),
            (16, "favicon-16x16"),
            (32, "favicon-32x32"),
            (192, "icon-192x192"),
            (512, "icon-512x512"),
        ):
            save(tile(px, channel), f"{folder}/{web}-web-{name}.png", optimize=True)
        save_ico(channel, f"{folder}/{web}-web-favicon.ico")
        save_ico(channel, f"{folder}/{web}-windows.ico")

    public = ROOT / "apps/web/public"
    for source, name in (
        ("apple-touch-180.png", "apple-touch-icon.png"),
        ("favicon-16x16.png", "favicon-16x16.png"),
        ("favicon-32x32.png", "favicon-32x32.png"),
        ("favicon.ico", "favicon.ico"),
        ("icon-192x192.png", "icon-192x192.png"),
        ("icon-512x512.png", "icon-512x512.png"),
    ):
        (public / name).write_bytes((ROOT / f"assets/dev/blueprint-web-{source}").read_bytes())

    square = {"radius": 10 / 128}
    for app in ("apps/docs/public", "apps/marketing/public"):
        save(tile(180, "prod", **square), f"{app}/apple-touch-icon.png", optimize=True)
        save_ico("prod", f"{app}/favicon.ico", **square)
    for px in (16, 32):
        save(tile(px, "prod", **square), f"apps/marketing/public/favicon-{px}x{px}.png", optimize=True)
    for channel, name in (("prod", "icon"), ("nightly", "icon-nightly")):
        save(tile(1024, channel, inset=100 / 1024), f"apps/marketing/src/assets/{name}.webp", quality=90)


def write_mobile():
    clear = lambda size: Image.new("RGBA", size, (0, 0, 0, 0))
    save(gradient((432, 432), *CHANNELS["dev"]), "apps/mobile/assets/android-icon-background-dev.png")
    launcher = paint_color(clear((432, 432)), 216, 216, 208)
    save(launcher, "apps/mobile/assets/android-icon-foreground.png", optimize=True)
    save(
        launcher,
        "apps/mobile-nitro/android/app/src/main/res/drawable-nodpi/ic_launcher_foreground.png",
        optimize=True,
    )
    save(mono((432, 432), 216, 216, 208), "apps/mobile/assets/android-icon-mark.png", optimize=True)
    save(mono((96, 96), 48, 48, 72), "apps/mobile/assets/android-notification-icon.png", optimize=True)
    mark = paint_color(clear((420, 324)), 210.5, 167.5, 290)
    for folder in ("", "light/"):
        save(mark, f"apps/mobile/assets/welcome-motion/{folder}mark.png", optimize=True)


def write_placeholders():
    concepts = "apps/marketing/public/95/t3-code-concepts"
    for concept in ("t3-code-lime", "t3-code-nightly-clouds"):
        for suffix, size in (("-320", (320, 400)), ("-640", (640, 800)), ("", (960, 1200))):
            save(placeholder(size), f"{concepts}/{concept}{suffix}.webp", quality=88)
    for name, size in (
        ("apps/marketing/src/assets/app-desktop.webp", (2880, 1800)),
        ("apps/marketing/src/assets/social-card.webp", (2400, 1260)),
        ("apps/marketing/src/assets/home/live-activity.webp", (1064, 336)),
        ("apps/marketing/src/assets/home/phone-threads.webp", (1206, 2622)),
        ("docs/user/images/drag-to-settle.webp", (1440, 900)),
        ("docs/user/images/right-panel.webp", (2880, 1800)),
    ):
        save(placeholder(size), name, quality=88)


if __name__ == "__main__":
    write_svgs()
    write_icons()
    write_mobile()
    write_placeholders()
