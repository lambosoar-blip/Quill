"""Reads the text on standard input aloud, sentence by sentence, with a Piper voice. voice.py <voice or empty> <words a minute> <1 = this voice only> <1 = make ready before the text comes>"""
import json, os, pathlib, re, subprocess, sys
from piper import PiperVoice, SynthesisConfig
D = pathlib.Path(__file__).resolve().parent / 'voices'
chosen, rate, only = sys.argv[1], float(sys.argv[2]), bool(sys.argv[3])
voices = json.loads((D / 'voices.json').read_text()); loaded = {}
def load(v): return loaded.setdefault(v['id'], None) or loaded.update({v['id']: PiperVoice.load(str(D / (v['id'] + '.onnx')))}) or loaded[v['id']]
LAST = pathlib.Path(os.environ.get('XDG_RUNTIME_DIR') or '/tmp', 'maya-last-voice')   # which voice spoke last, so probably the next one too
if len(sys.argv) > 4 and sys.argv[4]:
    last = LAST.read_text() if LAST.exists() else chosen
    load(next((v for v in voices if v['id'] == last), voices[0]))
text = sys.stdin.read()
if not text.strip(): sys.exit()
words = re.findall(r"[a-zà-ÿœ]+", text.lower())
def count(s): return sum(w in s.split() for w in words)
fr = count('le la les un une des et est je tu il elle nous vous que qui pas dans pour sur avec ce cette mais ou du au ne se bonjour oui ça j c l d n')
en = count('the a an and is i you he she we they that which not in for on with this but or of to it hello yes was are my your')
lang = 'fr' if fr > en else 'en'
v = next((v for v in voices if v['id'] == chosen), None)
if not v or (not only and len(text) > 24 and v['code'] != lang): v = next(v for v in voices if v['code'] == lang)
voice = load(v)
try: LAST.write_text(v['id'])
except OSError: pass
out = subprocess.Popen(['paplay', '--raw', '--format=s16le', '--channels=1', f'--rate={voice.config.sample_rate}'], stdin=subprocess.PIPE)
for chunk in voice.synthesize(text, SynthesisConfig(length_scale=max(.6, min(1.6, 180 / rate)))):
    out.stdin.write(chunk.audio_int16_bytes + b'\0' * int(voice.config.sample_rate * .16) * 2); out.stdin.flush()
out.stdin.close(); out.wait()
