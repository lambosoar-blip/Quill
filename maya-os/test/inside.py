"""Runs a command as root inside the pretend Mac and prints what it says. inside.py <folder> "command" [seconds]"""
import re, socket, sys, time
s = socket.socket(socket.AF_UNIX); s.connect(sys.argv[1] + '/serial'); s.settimeout(1)
s.sendall(b'\x03\n stty -echo cols 400; ' + sys.argv[2].encode() + b'; echo "<$?""END>"\n')
out, end = b'', time.time() + float(sys.argv[3] if len(sys.argv) > 3 else 20)
while time.time() < end and not re.search(rb'<\d+END>', out):
    try: out += s.recv(65536)
    except socket.timeout: pass
print(re.sub(r'\x1b\[[?0-9;]*[a-zA-Z]|\x1b\][^\a]*\a|\r', '', out.decode('utf-8', 'replace')).strip())
