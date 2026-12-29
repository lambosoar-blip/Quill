"""Reads the text on standard input aloud, sentence by sentence, with a Piper voice. voice.py <voice or empty> <words a minute> <1 = this voice only>"""
import json, pathlib, re, subprocess, sys
from piper import PiperVoice, SynthesisConfig
D = pathlib.Path(__file__).resolve().parent / 'voices'
chosen, rate, only = sys.argv[1], float(sys.argv[2]), bool(sys.argv[3])
text = sys.stdin.read()
voices = json.loads((D / 'voices.json').read_text())
words = re.findall(r"[a-zà-ÿœ]+", text.lower())
def count(s): return sum(w in s.split() for w in words)
fr = count('le la les un une des et est je tu il elle nous vous que qui pas dans pour sur avec ce cette mais ou du au ne se bonjour oui ça j c l d n')
en = count('the a an and is i you he she we they that which not in for on with this but or of to it hello yes was are my your')
lang = 'fr' if fr > en else 'en'
v = next((v for v in voices if v['id'] == chosen), None)
if not v or (not only and len(text) > 24 and v['code'] != lang): v = next(v for v in voices if v['code'] == lang)
voice = PiperVoice.load(str(D / (v['id'] + '.onnx')))
out = subprocess.Popen(['pw-cat', '-p', '--rate', str(voice.config.sample_rate), '--channels', '1', '--format', 's16', '-'], stdin=subprocess.PIPE)
for chunk in voice.synthesize(text, SynthesisConfig(length_scale=max(.6, min(1.6, 180 / rate)))):
    out.stdin.write(chunk.audio_int16_bytes + b'\0' * int(voice.config.sample_rate * .16) * 2); out.stdin.flush()
out.stdin.close(); out.wait()
