#!/usr/bin/python3
"""The power button. Ubuntu listens to it as well (systemd-logind), but does nothing when something else is under way or hangs. This
program runs from the start, lies in memory as a whole so that it works even when the stick gives nothing more, needs nobody else, and makes sure: first the gentle way, and when the computer is still on after a while,
the firm one, which still writes everything to the stick before the power goes. Only the power key is looked at, no other key is ever
noticed or kept. /var/lib/maya/power.txt says which buttons this computer has and when one was pressed."""
import ctypes, fcntl, glob, os, pathlib, pwd, select, signal, struct, subprocess, sys, threading, time
LOG = pathlib.Path('/var/lib/maya/power.txt'); KEY = 116; EVENT = struct.Struct('llHHi')
FIRST, FIRM = (float(x) for x in os.environ.get('MAYA_POWER_WAIT', '30 40').split())
def note(*w):
    l = time.strftime('%F %T  ') + ' '.join(map(str, w)); print(l, flush=True)
    try: old = LOG.read_text().splitlines()[-60:] if LOG.exists() else []; LOG.write_text('\n'.join(old + [l]) + '\n'); LOG.chmod(0o644)
    except OSError: pass
def has(fd):
    b = bytearray(96)
    try: fcntl.ioctl(fd, 0x80604521, b)      # EVIOCGBIT(EV_KEY)
    except OSError: return False
    return bool(b[KEY // 8] >> KEY % 8 & 1)
def name(fd):
    b = bytearray(128)
    try: fcntl.ioctl(fd, 0x80804506, b)
    except OSError: return '?'
    return bytes(b).split(b'\0')[0].decode('utf-8', 'replace')
def run(*c):
    try: subprocess.Popen(c, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); return True
    except OSError as e: note('could not run', c[0], e); return False
def safe():
    """Everything to the stick; but not longer than ten seconds, because a stick that hangs takes nothing more."""
    t = threading.Thread(target=os.sync, daemon=True); t.start(); t.join(10)
def off(who):
    note('pressed:', who); works = run('systemctl', 'poweroff')
    try: u = pwd.getpwnam('maya').pw_uid
    except (KeyError, OSError): u = 0
    if works and u and os.path.exists(f'/run/user/{u}/bus'): run('runuser', '-u', 'maya', '--', 'env', f'DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/{u}/bus', 'DISPLAY=:0', 'notify-send', '-a', 'Maya', 'Switching off', 'Wait until the screen is black before you take the stick out.')
    safe()
    if works: time.sleep(FIRST); note('still on, so the firm way'); works = run('systemctl', 'poweroff', '--force')
    if works: time.sleep(FIRM)
    note('still on, so the last way'); safe(); signal.signal(signal.SIGTERM, signal.SIG_IGN)
    for c in 'esuo':      # end programs, write everything, close the disks, off
        try: open('/proc/sysrq-trigger', 'w').write(c)
        except OSError: pass
        time.sleep(3)
def main():
    try: ctypes.CDLL(None).mlockall(3)      # all of this program, now and later
    except (OSError, AttributeError): pass
    open_, ways = {}, {}; looked = 0; asleep = time.clock_gettime(time.CLOCK_BOOTTIME) - time.monotonic(); woke = -99
    while True:
        if time.monotonic() - looked > 5:
            looked = time.monotonic()
            for p in glob.glob('/dev/input/event*'):
                if p in ways: continue
                try: fd = os.open(p, os.O_RDONLY | os.O_NONBLOCK | os.O_CLOEXEC)
                except OSError: continue
                ways[p] = fd
                if has(fd): open_[fd] = (p, name(fd)); note('button on:', name(fd))
                else: os.close(fd); ways[p] = None
            for p in [p for p in ways if not os.path.exists(p)]:
                fd = ways.pop(p)
                if fd in open_: open_.pop(fd); os.close(fd)
        ready = select.select(list(open_), [], [], 5)[0]; gap = time.clock_gettime(time.CLOCK_BOOTTIME) - time.monotonic()
        if gap - asleep > 2: woke = time.monotonic()      # the press that woke the computer must not switch it off
        asleep = gap
        for fd in ready:
            try: d = os.read(fd, EVENT.size * 64)
            except OSError: p, _ = open_.pop(fd); ways.pop(p, None); os.close(fd); continue
            for _, _, kind, code, value in EVENT.iter_unpack(d[:len(d) // EVENT.size * EVENT.size]):
                if kind == 1 and code == KEY and value == 1:
                    if time.monotonic() - woke < 4: note('pressed while waking, left alone')
                    else: off(open_[fd][1])
if __name__ == '__main__': main()
