"""Generate the P8 icon set: 12 group glyphs plus two server marks.

Every mark is one flat two-tone shape on a rounded square, in the console
palette (ink #12161f, amber #ff9f2e / #ffb45c, light paper #fff7ec).
Each shape is written as data, then emitted as an SVG and as a 48 and 96 px
PNG rendered at 4x and downsampled, so the three files never drift apart.
"""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
os.makedirs(OUT, exist_ok=True)

INK = "#12161f"
AMBER = "#ff9f2e"
AMBER_SOFT = "#ffb45c"
PAPER = "#fff7ec"
BROWN = "#a03d00"

GLYPHS = {
    "code": [
        ("polyline", [(17, 14), (9, 24), (17, 34)]),
        ("polyline", [(31, 14), (39, 24), (31, 34)]),
        ("line", (28, 11, 20, 37)),
    ],
    "data": [
        ("rect", (11, 11, 37, 37)),
        ("line", (11, 24, 37, 24)),
        ("line", (22, 24, 22, 37)),
    ],
    "git": [
        ("circle", (16, 15, 4)),
        ("circle", (16, 34, 4)),
        ("circle", (33, 24, 4)),
        ("line", (16, 19, 16, 30)),
        ("polyline", [(20, 15), (26, 15), (30, 21)]),
        ("polyline", [(20, 34), (26, 34), (30, 28)]),
    ],
    "shell": [
        ("rect", (8, 10, 40, 38)),
        ("polyline", [(15, 19), (21, 24), (15, 29)]),
        ("line", (25, 30, 34, 30)),
    ],
    "net": [
        ("circle", (24, 24, 14)),
        ("ellipse", (15, 10, 33, 38)),
        ("line", (10, 24, 38, 24)),
    ],
    "agent": [
        ("circle", (24, 16, 6)),
        ("polyline", [(11, 37), (14, 30), (20, 27), (28, 27), (34, 30), (37, 37)]),
    ],
    "plan": [
        ("dot", (12, 15, 2)),
        ("dot", (12, 24, 2)),
        ("dot", (12, 33, 2)),
        ("line", (18, 15, 38, 15)),
        ("line", (18, 24, 38, 24)),
        ("line", (18, 33, 31, 33)),
    ],
    "observe": [("polyline", [(7, 26), (16, 26), (20, 13), (27, 36), (31, 26), (41, 26)])],
    "secure": [
        ("poly", [(24, 8), (38, 14), (38, 24), (24, 40), (10, 24), (10, 14)]),
        ("polyline", [(18, 24), (22, 29), (31, 19)]),
    ],
    "craft": [
        ("poly", [(24, 7), (28, 20), (41, 24), (28, 28), (24, 41), (20, 28), (7, 24), (20, 20)]),
    ],
    "connect": [
        ("circle", (17, 17, 7)),
        ("circle", (31, 31, 7)),
        ("line", (22, 22, 26, 26)),
    ],
    "system": [
        ("circle", (24, 24, 9)),
        ("line", (24, 6, 24, 12)),
        ("line", (24, 36, 24, 42)),
        ("line", (6, 24, 12, 24)),
        ("line", (36, 24, 42, 24)),
        ("line", (11, 11, 15, 15)),
        ("line", (33, 33, 37, 37)),
        ("line", (37, 11, 33, 15)),
        ("line", (15, 33, 11, 37)),
    ],
    "server": [
        ("poly", [(24, 6), (39, 14.5), (39, 31.5), (24, 40), (9, 31.5), (9, 14.5)]),
        ("dot", (24, 23, 4.5)),
    ],
}

TONES = {
    "group": (INK, AMBER, AMBER_SOFT),
    "server-dark": (INK, AMBER, AMBER_SOFT),
    "server-light": (PAPER, AMBER, BROWN),
}

S = 4


def draw_glyph(draw, prims, color, width=S * 3.4):
    for prim in prims:
        kind = prim[0]
        if kind == "line":
            x1, y1, x2, y2 = prim[1]
            draw.line([(x1 * S, y1 * S), (x2 * S, y2 * S)], fill=color, width=int(width))
        elif kind == "polyline":
            pts = [(x * S, y * S) for x, y in prim[1]]
            draw.line(pts, fill=color, width=int(width), joint="curve")
        elif kind == "poly":
            pts = [(x * S, y * S) for x, y in prim[1]]
            draw.line(pts + [pts[0]], fill=color, width=int(width), joint="curve")
        elif kind == "circle":
            cx, cy, r = prim[1]
            draw.ellipse(
                [(cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S],
                outline=color,
                width=int(width),
            )
        elif kind == "dot":
            cx, cy, r = prim[1]
            draw.ellipse([(cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S], fill=color)
        elif kind == "ellipse":
            x1, y1, x2, y2 = prim[1]
            draw.ellipse([x1 * S, y1 * S, x2 * S, y2 * S], outline=color, width=int(width * 0.8))
        elif kind == "rect":
            x1, y1, x2, y2 = prim[1]
            draw.rounded_rectangle(
                [x1 * S, y1 * S, x2 * S, y2 * S], radius=3 * S, outline=color, width=int(width)
            )


def make_png(prims, tone, size, path):
    bg, border, glyph = TONES[tone]
    img = Image.new("RGBA", (48 * S, 48 * S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([0, 0, 48 * S - 1, 48 * S - 1], radius=10 * S, fill=bg)
    draw.rounded_rectangle(
        [1 * S, 1 * S, 47 * S, 47 * S], radius=9 * S, outline=border, width=int(1.6 * S)
    )
    draw_glyph(draw, prims, glyph)
    img = img.resize((size, size), Image.LANCZOS)
    # One flat tone, so a 64-colour palette keeps every edge and cuts the file
    # to about a tenth: the whole set stays under the 60 KB budget.
    img = img.quantize(colors=64, method=Image.FASTOCTREE)
    img.save(path, optimize=True)


def svg_body(prims):
    out = []
    for prim in prims:
        kind = prim[0]
        if kind == "line":
            x1, y1, x2, y2 = prim[1]
            out.append(f'<path d="M{x1} {y1}L{x2} {y2}"/>')
        elif kind == "polyline":
            pts = " L".join(f"{x} {y}" for x, y in prim[1])
            out.append(f'<path d="M{pts}"/>')
        elif kind == "poly":
            pts = " L".join(f"{x} {y}" for x, y in prim[1])
            out.append(f'<path d="M{pts}Z"/>')
        elif kind == "circle":
            cx, cy, r = prim[1]
            out.append(f'<circle cx="{cx}" cy="{cy}" r="{r}"/>')
        elif kind == "dot":
            cx, cy, r = prim[1]
            out.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="currentColor" stroke="none"/>')
        elif kind == "ellipse":
            x1, y1, x2, y2 = prim[1]
            cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
            out.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{(x2 - x1) / 2}" ry="{(y2 - y1) / 2}"/>')
        elif kind == "rect":
            x1, y1, x2, y2 = prim[1]
            out.append(f'<rect x="{x1}" y="{y1}" width="{x2 - x1}" height="{y2 - y1}" rx="3"/>')
    return "\n  ".join(out)


def make_svg(prims, tone, path):
    bg, border, glyph = TONES[tone]
    body = svg_body(prims)
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" role="img">
  <rect x="1" y="1" width="46" height="46" rx="9" fill="{bg}" stroke="{border}" stroke-width="1.6"/>
  <g fill="none" stroke="{glyph}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" color="{glyph}">
  {body}
  </g>
</svg>
'''
    with open(path, "w", encoding="utf8") as handle:
        handle.write(svg)


for name, prims in GLYPHS.items():
    if name == "server":
        for variant in ("light", "dark"):
            make_png(prims, f"server-{variant}", 48, f"{OUT}/server-{variant}-48.png")
            make_png(prims, f"server-{variant}", 96, f"{OUT}/server-{variant}-96.png")
            make_svg(prims, f"server-{variant}", f"{OUT}/server-{variant}.svg")
        continue
    make_png(prims, "group", 48, f"{OUT}/group-{name}-48.png")
    make_png(prims, "group", 96, f"{OUT}/group-{name}-96.png")
    make_svg(prims, "group", f"{OUT}/group-{name}.svg")

total = 0
for name in sorted(os.listdir(OUT)):
    path = os.path.join(OUT, name)
    size = os.path.getsize(path)
    total += size
    print(f"{name:28} {size:6} B")
print(f"total {total} B ({total / 1024:.1f} KB)")
