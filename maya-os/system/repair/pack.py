"""Extra start-up archives (cpio, "newc"). Files in one are added to the normal start-up archive, or take the place of those with the same name.
As a program: pack.py <unpacked system> <file>, the archive that checks the stick at each start (see fsck beside this file)."""
import pathlib, stat, sys
def pack(files):
    """files: [(name, data or None for a folder)], everything root's and executable."""
    out = bytearray()
    for n, (name, data) in enumerate([*files, ('TRAILER!!!', b'')], 1):
        b = name.encode() + b'\0'; mode = 0 if name == 'TRAILER!!!' else 0o755 | (stat.S_IFDIR if data is None else stat.S_IFREG); data = data or b''
        out += b'070701' + b''.join(b'%08X' % x for x in (n, mode, 0, 0, 1, 0, len(data), 0, 0, 0, 0, len(b), 0)) + b
        out += bytes(-len(out) % 4) + data; out += bytes(-len(out) % 4)
    return bytes(out + bytes(-len(out) % 512))
if __name__ == '__main__':
    root, here = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).resolve().parent; L = root / 'usr/lib/x86_64-linux-gnu'
    libs = ('libc.so.6', 'libext2fs.so.2', 'libcom_err.so.2', 'libblkid.so.1', 'libuuid.so.1', 'libe2p.so.2')
    # with its own copies of what it needs, so that it does not depend on what else is in the start-up archive
    pathlib.Path(sys.argv[2]).write_bytes(pack([('maya-repair', None), ('maya-repair/e2fsck', (root / 'usr/sbin/e2fsck').read_bytes()), ('maya-repair/ld.so', (L / 'ld-linux-x86-64.so.2').read_bytes()),
        *((f'maya-repair/{n}', (L / n).read_bytes()) for n in libs), ('usr/sbin/logsave', (here / 'logsave').read_bytes()), ('usr/sbin/fsck', (here / 'fsck').read_bytes())]))   # fsck last: when it is there, all of it is
