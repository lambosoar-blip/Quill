# Builds the GECToR proofreader that ships inside Quill for Windows.
#
# Uses Grammarly's official GECToR RoBERTa weights (Apache-2.0), loads them with
# gotutiyan's GECToR code (MIT), exports them to ONNX, shrinks them to 8-bit, and
# writes the small files Quill needs next to the model. It also runs the original
# Python predictor on test sentences, so the JavaScript port can be checked against it.
import json, os, subprocess, sys, time, urllib.request
import torch

OUT = sys.argv[1] if len(sys.argv) > 1 else 'gector-out'
os.makedirs(OUT, exist_ok=True)
WORK = '/tmp/gector-work'
os.makedirs(WORK, exist_ok=True)

def sh(cmd):
    print('+', cmd, flush=True)
    subprocess.run(cmd, shell=True, check=True)

# ---- official vocabulary, verb forms and licence
if not os.path.exists(f'{WORK}/official'):
    sh(f'git clone --depth 1 https://github.com/grammarly/gector {WORK}/official')
print(open(f'{WORK}/official/LICENSE').read()[:400])
weights = f'{WORK}/roberta_1_gectorv2.th'
if not os.path.exists(weights):
    urllib.request.urlretrieve('https://grammarly-nlp-data-public.s3.amazonaws.com/gector/roberta_1_gectorv2.th', weights)
print('weights', os.path.getsize(weights))

import gector
cli = os.path.join(os.path.dirname(gector.__file__), 'cli', 'predict.py')
print('=' * 20, 'cli/predict.py'); print(open(cli).read())

from gector import GECToR, predict, load_verb_dict
from transformers import AutoTokenizer
model = GECToR.from_official_pretrained(
    weights, special_tokens_fix=1, transformer_model='roberta-base',
    vocab_path=f'{WORK}/official/data/output_vocabulary', max_length=80)
model.eval()
print('labels', len(model.config.id2label), 'official', model.config.is_official_model)
