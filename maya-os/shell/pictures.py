"""Her eyes: photos of paper and scanned pages, made ready for the company that answers (hands.js, read_file). A picture
goes out only inside the one question about it: the page asks with a mark, and `put_in` puts the picture in its place."""
import base64, os, pathlib, re, subprocess, tempfile
m = None                    # maya.py puts itself here
kept = {}; MOST = 12        # pages at a time; the marks of the last few are kept
SIDE = 2000                 # dots along the longer side: small print stays readable, and more is not looked at
OLD = {'.heic', '.heif', '.tif', '.tiff'}   # kinds that a page can't show by itself

def keep(kind, data):
    n = os.urandom(8).hex(); kept[n] = base64.b64encode(data).decode()
    for old in list(kept)[:-4 * MOST]: kept.pop(old, None)
    return {'kind': kind, 'mark': f'@@picture-{n}@@'}
def put_in(body): return re.sub(r'"data":"@@picture-([0-9a-f]{16})@@"', lambda x: f'"data":"{kept.get(x[1], "")}"', body)

def jpeg(p, side=SIDE):
    """The picture upright, no larger than needed."""
    from gi.repository import GdkPixbuf
    b = GdkPixbuf.Pixbuf.new_from_file(str(p)).apply_embedded_orientation(); w, h = b.get_width(), b.get_height(); f = min(1, side / max(w, h))
    if f < 1: b = b.scale_simple(max(1, round(w * f)), max(1, round(h * f)), GdkPixbuf.InterpType.BILINEAR)
    if b.get_has_alpha(): b = b.composite_color_simple(b.get_width(), b.get_height(), GdkPixbuf.InterpType.NEAREST, 255, 8, 0xffffff, 0xffffff)
    ok, d = b.save_to_bufferv('jpeg', ['quality'], ['86']); return bytes(d)
def picture(p):
    e = p.suffix.lower()
    if e in ('.svg', '.avif'): raise ValueError('this kind of picture can\'t be read')
    if e == '.webp':
        d = p.read_bytes()
        if len(d) > 4_000_000: raise ValueError('it is too large')
        return keep('image/webp', d)
    return keep('image/jpeg', jpeg(p))
def pages(p, first, last):
    with tempfile.TemporaryDirectory() as d:
        r = m.run('pdftoppm', '-jpeg', '-jpegopt', 'quality=86', '-scale-to', str(SIDE), '-f', str(first), '-l', str(last), str(p), d + '/p', wait=180)
        out = [keep('image/jpeg', q.read_bytes()) for q in sorted(pathlib.Path(d).iterdir())]
    if not out: raise ValueError(r.stderr.strip()[:200] or 'no pages came out')
    return out
def shown(p):
    """For the documents at the right: something that a page can show."""
    return 'data:image/jpeg;base64,' + base64.b64encode(jpeg(p)).decode()
