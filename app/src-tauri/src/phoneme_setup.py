"""Install and verify the pinned English phoneme alignment checkpoint."""
import ctypes
import ctypes.util
import hashlib
import json
import shutil
import sys
from pathlib import Path

REVISION = 'ae45363bf3413b374fecd9dc8bc1df0e24c3b7f4'
FILES = ['config.json', 'preprocessor_config.json', 'pytorch_model.bin', 'special_tokens_map.json', 'tokenizer_config.json', 'vocab.json']
SHA256 = '3173bde9e9ce490fa0f989e413c42f25bc1820c020adc1e6b9b87025b3cfcc5e'


def main(root):
    import torch
    import torchaudio
    from huggingface_hub import snapshot_download
    from transformers import AutoModelForCTC, AutoTokenizer
    espeak = ctypes.util.find_library('espeak-ng')
    rubberband = ctypes.util.find_library('rubberband')
    if not espeak or not rubberband:
        raise RuntimeError('Phoneme alignment requires the system eSpeak NG and Rubber Band libraries.')
    ctypes.CDLL(espeak)
    lib = ctypes.CDLL(rubberband)
    if not hasattr(lib, 'rubberband_set_key_frame_map'):
        raise RuntimeError('The installed Rubber Band library does not support timing maps.')
    if not hasattr(torchaudio.functional, 'forced_align'):
        raise RuntimeError('The installed torchaudio does not support phoneme alignment.')
    snapshot = Path(snapshot_download('facebook/wav2vec2-lv-60-espeak-cv-ft', revision=REVISION, allow_patterns=FILES))
    digest = hashlib.sha256()
    with (snapshot / 'pytorch_model.bin').open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            digest.update(chunk)
    if digest.hexdigest() != SHA256:
        raise ValueError('The phoneme model checksum did not match the pinned checkpoint.')
    dest = root / 'models'
    dest.mkdir(exist_ok=True)
    for name in FILES:
        shutil.copyfile(snapshot / name, dest / name)
    tokenizer = AutoTokenizer.from_pretrained(dest, local_files_only=True)
    if not tokenizer('test', add_special_tokens=False).input_ids:
        raise ValueError('The phoneme tokenizer could not produce tokens.')
    model = AutoModelForCTC.from_pretrained(dest, local_files_only=True)
    if torch.cuda.is_available():
        model.to('cuda')
    (root / 'model-revision.json').write_text(json.dumps({'repository': 'facebook/wav2vec2-lv-60-espeak-cv-ft', 'revision': REVISION}))
    print(json.dumps({'ready': True, 'modelReady': True}), flush=True)


if __name__ == '__main__':
    main(Path(sys.argv[1]))
