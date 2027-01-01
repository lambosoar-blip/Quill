"""Builds Claude.app and Duet.app into one zip: python3 build.py <out.zip>"""
import io, os, struct, sys, zipfile
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
VERSION = "2.0"
APPS = [
    ("Claude", "https://claude.ai/", "claude-launcher"),
    ("Duet", "https://claude.ai/code/project/chan_01MF1Esxj6U9PyVH2AyRmjbU", "duet-launcher"),
]
PLIST = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>{name}</string>
  <key>CFBundleDisplayName</key><string>{name}</string>
  <key>CFBundleIdentifier</key><string>local.lambosoa.{ident}</string>
  <key>CFBundleVersion</key><string>{version}</string>
  <key>CFBundleShortVersionString</key><string>{version}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>{name}</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>LSMinimumSystemVersion</key><string>10.10</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
"""


def bubble(size, box, radius, tail, color):
    layer = Image.new("RGBA", (size, size))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle(box, radius, fill=color)
    d.polygon(tail, fill=color)
    return layer


def icon(name):
    s = 2048
    top, bottom = ((226, 132, 92), (190, 84, 52)) if name == "Claude" else ((70, 84, 140), (36, 42, 84))
    ramp = Image.new("RGBA", (1, s))
    for y in range(s):
        t = y / s
        ramp.putpixel((0, y), tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)) + (255,))
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle((190, 190, 1858, 1858), 375, fill=255)
    img = Image.new("RGBA", (s, s))
    img.paste(ramp.resize((s, s)), (0, 0), mask)
    if name == "Claude":
        img.alpha_composite(bubble(s, (500, 560, 1548, 1310), 240, [(700, 1250), (700, 1560), (1010, 1290)], (255, 247, 238, 255)))
        d = ImageDraw.Draw(img)
        for x in (764, 1024, 1284):
            d.ellipse((x - 72, 863, x + 72, 1007), fill=(200, 94, 60, 255))
    else:
        img.alpha_composite(bubble(s, (430, 500, 1270, 1100), 200, [(580, 1040), (580, 1310), (850, 1080)], (240, 150, 108, 255)))
        img.alpha_composite(bubble(s, (778, 860, 1618, 1460), 200, [(1468, 1400), (1468, 1670), (1198, 1440)], (255, 247, 238, 255)))
    out = b""
    for kind, px in ((b"ic11", 32), (b"ic12", 64), (b"ic07", 128), (b"ic08", 256), (b"ic09", 512), (b"ic10", 1024)):
        b = io.BytesIO()
        img.resize((px, px), Image.LANCZOS).save(b, "PNG")
        out += kind + struct.pack(">I", len(b.getvalue()) + 8) + b.getvalue()
    return b"icns" + struct.pack(">I", len(out) + 8) + out


def main(path):
    script = open(os.path.join(HERE, "launcher.sh")).read()
    css = open(os.path.join(HERE, "window.css")).read().rstrip()
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        def add(name, data, mode=0o644):
            i = zipfile.ZipInfo(name, (2027, 1, 1, 0, 0, 0))
            i.create_system, i.external_attr = 3, (0o100000 | mode) << 16
            i.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(i, data)
        for name, url, ident in APPS:
            c = f"{name}.app/Contents/"
            add(c + "Info.plist", PLIST.format(name=name, ident=ident, version=VERSION))
            add(c + "MacOS/" + name, script.replace("@NAME@", name).replace("@URL@", url).replace("@CSS@", css), 0o755)
            add(c + "Resources/icon.icns", icon(name))


main(sys.argv[1])
