# Builds the GECToR proofreader that ships inside Quill for Windows.
#
# Uses Grammarly's official GECToR RoBERTa weights (Apache-2.0), loads them with
# gotutiyan's GECToR code (MIT), exports them to ONNX, shrinks them to 8-bit, and
# writes the small files Quill needs next to the model. It also runs the original
# Python predictor on test sentences, so the JavaScript port can be checked against it.
#
#   python convert.py OUT_DIR
import json, os, shutil, subprocess, sys, time, urllib.request
import numpy as np
import torch

OUT = sys.argv[1] if len(sys.argv) > 1 else 'gector-out'
os.makedirs(OUT, exist_ok=True)
WORK = '/tmp/gector-work'
os.makedirs(WORK, exist_ok=True)
KEEP_CONFIDENCE = 0.2   # Grammarly's recommended settings for the RoBERTa model
MIN_ERROR_PROB = 0.5
MAX_LENGTH = 80

def sh(cmd):
    print('+', cmd, flush=True)
    subprocess.run(cmd, shell=True, check=True)

# ---- official vocabulary, verb forms, licence and weights
if not os.path.exists(f'{WORK}/official'):
    sh(f'git clone --depth 1 https://github.com/grammarly/gector {WORK}/official')
weights = f'{WORK}/roberta_1_gectorv2.th'
if not os.path.exists(weights):
    urllib.request.urlretrieve('https://grammarly-nlp-data-public.s3.amazonaws.com/gector/roberta_1_gectorv2.th', weights)
print('weights', os.path.getsize(weights))

# the official weights were saved on a GPU machine
_load = torch.load
torch.load = lambda *a, **k: _load(*a, **dict(k, map_location='cpu'))

from gector import GECToR, predict, load_verb_dict
from gector.predict import edit_src_by_tags
from transformers import AutoTokenizer
model = GECToR.from_official_pretrained(
    weights, special_tokens_fix=1, transformer_model='roberta-base',
    vocab_path=f'{WORK}/official/data/output_vocabulary', max_length=MAX_LENGTH).eval()
tokenizer = AutoTokenizer.from_pretrained('roberta-base', add_prefix_space=True)
tokenizer.add_special_tokens({'additional_special_tokens': ['$START']})
encode, decode = load_verb_dict(f'{WORK}/official/data/verb-form-vocab.txt')
cfg = model.config
cfg.max_length = MAX_LENGTH  # newer transformers drop it from the config
print('labels', len(cfg.id2label), 'START id', tokenizer.convert_tokens_to_ids('$START'))

# ---- test sentences (already split into words, the way Quill splits them)
SENTS = [
    'This are a wrong sentences .',
    'Their was a cat sleeping on the the windowsill .',
    'She go to the market every days .',
    'He have been working here since three years .',
    'I did n\'t knew what to say .',
    'The children was playing in the garden when it start to rain .',
    'We discussed about the problem yesterday .',
    'Its a beautiful day , is n\'t it ?',
    '" Hello , " she said , and walked away .',
    'The colour of the sky was grey .',
    'Despite of the rain , they went outside .',
    'He is more taller than his brother .',
    'This is a correct sentence .',
    'I am agree with you .',
    'She sat by the fire , reading a letter from her sister in Lyon .',
    'If I would have known , I would have came earlier .',
    'There is many reasons for this .',
    'The informations was useful .',
    'He walked quick to the door .',
    'They was happy .',
    'Élodie wrote : “ We has arrived safely , ” and smiled .',
]
t0 = time.time()
torch_out = predict(model, tokenizer, SENTS, encode, decode, keep_confidence=KEEP_CONFIDENCE,
                    min_error_prob=MIN_ERROR_PROB, batch_size=32, n_iteration=5)
print('torch predict', round(time.time() - t0, 2), 's')
for s, o in zip(SENTS, torch_out):
    print('  ', s, '=>', o)

# first-iteration token ids, for checking Quill's tokenizer
first = tokenizer([['$START'] + s.split(' ') for s in SENTS], is_split_into_words=True,
                  add_special_tokens=False, truncation=True, max_length=MAX_LENGTH)
word_ids = [first.word_ids(i) for i in range(len(SENTS))]

# ---- export to ONNX
class Wrap(torch.nn.Module):
    def __init__(self, m):
        super().__init__()
        self.m = m
    def forward(self, input_ids, attention_mask):
        o = self.m(input_ids=input_ids, attention_mask=attention_mask)
        return o.logits_labels, o.logits_d

fp32 = f'{WORK}/gector-fp32.onnx'
dummy = tokenizer([['$START'] + SENTS[0].split(' ')], is_split_into_words=True, add_special_tokens=False, return_tensors='pt')
torch.onnx.export(Wrap(model), (dummy['input_ids'], dummy['attention_mask']), fp32,
                  input_names=['input_ids', 'attention_mask'], output_names=['logits_labels', 'logits_d'],
                  dynamic_axes={'input_ids': {0: 'batch', 1: 'seq'}, 'attention_mask': {0: 'batch', 1: 'seq'},
                                'logits_labels': {0: 'batch', 1: 'seq'}, 'logits_d': {0: 'batch', 1: 'seq'}},
                  opset_version=17, do_constant_folding=True, dynamo=False)
from onnxruntime.quantization import quantize_dynamic, QuantType
int8 = f'{OUT}/gector.onnx'
quantize_dynamic(fp32, int8, weight_type=QuantType.QInt8)
print('sizes MB: fp32', os.path.getsize(fp32) // 2**20, 'int8', os.path.getsize(int8) // 2**20)

# ---- the same prediction with ONNX Runtime, in plain Python, mirroring what Quill does
import onnxruntime as ort
def make_predict(path):
    sess = ort.InferenceSession(path, providers=['CPUExecutionProvider'])
    keep = cfg.label2id['$KEEP']
    no_corr = {cfg.label2id[l] for l in ['$KEEP', '<OOV>', '<PAD>']}
    def softmax(x):
        e = np.exp(x - x.max(-1, keepdims=True)); return e / e.sum(-1, keepdims=True)
    def _predict(srcs):
        enc = tokenizer(srcs, is_split_into_words=True, add_special_tokens=False, truncation=True,
                        max_length=MAX_LENGTH, padding=True, return_tensors='np')
        ll, ld = sess.run(None, {'input_ids': enc['input_ids'].astype(np.int64),
                                 'attention_mask': enc['attention_mask'].astype(np.int64)})
        pl, pd = softmax(ll), softmax(ld)
        pl[:, :, keep] += KEEP_CONFIDENCE
        ids = pl.argmax(-1)
        out_labels, out_nc = [], []
        for i in range(len(srcs)):
            wid = enc.word_ids(i)
            # the same word mask as gector's predict (it starts with previous id 0)
            mask, prev = [], 0
            for w in wid:
                mask.append(0 if w is None else (1 if prev != w else 0)); prev = w
            maxerr = (pd[i, :, cfg.d_label2id['$INCORRECT']] * np.array(mask)).max()
            row = ids[i].copy()
            if maxerr < MIN_ERROR_PROB:
                row[:] = keep
            row[pl[i].max(-1) < MIN_ERROR_PROB] = keep
            labels, nc, prevw = [], True, None
            for j, w in enumerate(wid):
                if w is None:
                    continue
                if w != prevw:
                    labels.append(cfg.id2label[int(row[j])])
                    if int(row[j]) not in no_corr:
                        nc = False
                prevw = w
            out_labels.append(labels); out_nc.append(nc)
        return out_labels, out_nc
    def run(sents):
        # One sentence at a time, as Quill does: the 8-bit model scales its numbers over
        # the whole batch, so a sentence checked beside others can get a different answer.
        return [run_batch([s])[0] for s in sents]
    def run_batch(sents):
        srcs = [['$START'] + s.split(' ') for s in sents]
        final = [None] * len(srcs)
        todo, idx = srcs, list(range(len(srcs)))
        for _ in range(5):
            labels, nc = _predict(todo)
            nt, nl, ni = [], [], []
            for i, yes in enumerate(nc):
                if yes:
                    final[idx[i]] = ' '.join(todo[i]).replace('$START ', '')
                else:
                    nt.append(todo[i]); nl.append(labels[i]); ni.append(idx[i])
            if not nt:
                todo, idx = [], []
                break
            todo, idx = edit_src_by_tags(nt, nl, encode, decode), ni
        for i in range(len(todo)):
            final[idx[i]] = ' '.join(todo[i]).replace('$START ', '')
        return final
    return run

t0 = time.time()
ort_fp32 = make_predict(fp32)(SENTS)
ort_int8 = make_predict(int8)(SENTS)
print('onnx predict x2', round(time.time() - t0, 2), 's')
agree32 = sum(a == b for a, b in zip(ort_fp32, torch_out))
agree8 = sum(a == b for a, b in zip(ort_int8, torch_out))
print(f'ONNX fp32 agrees with PyTorch on {agree32}/{len(SENTS)}; 8-bit on {agree8}/{len(SENTS)}')
for s, a, b in zip(SENTS, torch_out, ort_int8):
    if a != b:
        print('  differs:', s, '| torch:', a, '| int8:', b)

# ---- the files Quill needs
labels = [cfg.id2label[i] for i in range(len(cfg.id2label) - 1)]  # the model has no <PAD> output
json.dump(labels, open(f'{OUT}/labels.json', 'w'), ensure_ascii=False)
json.dump(decode, open(f'{OUT}/verbs.json', 'w'), ensure_ascii=False)
from huggingface_hub import hf_hub_download
for name in ['vocab.json', 'merges.txt']:
    shutil.copy(hf_hub_download('FacebookAI/roberta-base', name), f'{OUT}/{name}')
json.dump({
    'startId': tokenizer.convert_tokens_to_ids('$START'), 'padId': tokenizer.pad_token_id,
    'maxLength': MAX_LENGTH, 'keepIndex': cfg.label2id['$KEEP'], 'incorrectIndex': cfg.d_label2id['$INCORRECT'],
    'noCorrection': [cfg.label2id[l] for l in ['$KEEP', '<OOV>']],
    'keepConfidence': KEEP_CONFIDENCE, 'minErrorProb': MIN_ERROR_PROB, 'iterations': 5,
}, open(f'{OUT}/meta.json', 'w'), indent=1)
json.dump([{'src': s, 'ids': first['input_ids'][i], 'wordIds': word_ids[i], 'torch': torch_out[i], 'int8': ort_int8[i]}
           for i, s in enumerate(SENTS)], open(f'{OUT}/reference.json', 'w'), ensure_ascii=False, indent=1)
shutil.copy(f'{WORK}/official/LICENSE', f'{OUT}/LICENSE-GECToR.txt')
with open(f'{OUT}/NOTICE.txt', 'w') as f:
    f.write('Quill\'s proofreader uses GECToR (Grammarly, Apache License 2.0), '
            'https://github.com/grammarly/gector, model roberta_1_gectorv2, converted to ONNX and 8-bit.\n'
            'RoBERTa tokenizer files from roberta-base (MIT). GECToR loading code and edit logic adapted from gotutiyan/gector.\n')
for n in sorted(os.listdir(OUT)):
    print(n, os.path.getsize(f'{OUT}/{n}'))
