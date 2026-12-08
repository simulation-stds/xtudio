"""Pinned SenseVoice analysis for phrase-level voice-to-voice guidance."""
import argparse
import hashlib
import json
import re
import shutil
from pathlib import Path

REVISION = '3847d57b6bdf2dd8875cb1508d2af43d80a16bf7'
FILES = ['model.pt', 'config.yaml', 'configuration.json', 'am.mvn', 'chn_jpn_yue_eng_ko_spectok.bpe.model']


def load_model(root):
    from funasr import AutoModel
    return AutoModel(model=str(root / 'models'), device='cpu', ncpu=4, disable_update=True, disable_pbar=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('operation', choices=['setup', 'analyze'])
    parser.add_argument('root', type=Path)
    parser.add_argument('--request')
    parser.add_argument('--output')
    args = parser.parse_args()
    if args.operation == 'setup':
        from huggingface_hub import snapshot_download
        snapshot = Path(snapshot_download('FunAudioLLM/SenseVoiceSmall', revision=REVISION, allow_patterns=FILES))
        digest = hashlib.sha256()
        with (snapshot / 'model.pt').open('rb') as checkpoint:
            for block in iter(lambda: checkpoint.read(1024 * 1024), b''):
                digest.update(block)
        if digest.hexdigest() != '833ca2dcfdf8ec91bd4f31cfac36d6124e0c459074d5e909aec9cabe6204a3ea':
            raise ValueError('SenseVoice checkpoint checksum does not match the pinned model.')
        dest = args.root / 'models'
        dest.mkdir(exist_ok=True)
        for name in FILES:
            shutil.copyfile(snapshot / name, dest / name)
        (args.root / 'model-revision.json').write_text(json.dumps({'repository': 'FunAudioLLM/SenseVoiceSmall', 'revision': REVISION}))
        load_model(args.root)
        print(json.dumps({'ready': True, 'modelReady': True}), flush=True)
        return
    import numpy as np
    import soundfile as sf
    from voice_to_voice_timing import phrases_from_words
    request = json.loads(Path(args.request).read_text())
    audio, rate = sf.read(request['source'], dtype='float32')
    if audio.ndim != 1 or rate != 16000:
        raise ValueError('Analysis source must be mono 16 kHz audio.')
    model = load_model(args.root)
    phrases = phrases_from_words(request['words'], float(request['duration']))
    observations = []
    for index, phrase in enumerate(phrases):
        chunk = audio[round(phrase.start * rate):round(phrase.end * rate)]
        if len(chunk) < 1600:
            chunk = np.pad(chunk, (0, 1600 - len(chunk)))
        result = model.generate(input=chunk, language='auto', use_itn=False, batch_size_s=60)
        raw = str(result[0].get('text', '')) if result else ''
        tags = re.findall(r'<\|([^|]+)\|>', raw)
        emotion = next((tag for tag in tags if tag in {'ANGRY', 'HAPPY', 'SAD', 'NEUTRAL', 'FEARFUL', 'DISGUSTED', 'SURPRISED'}), None)
        observations.append({'start': phrase.start, 'end': phrase.end, 'emotion': emotion, 'event': next((tag for tag in tags if tag in {'Speech', 'Music', 'Laughter', 'Cry', 'Sneeze', 'Cough'}), None), 'rms': float(np.sqrt(np.mean(chunk ** 2)))})
        print(f'SenseVoice: analyzed phrase {index + 1}/{len(phrases)}', flush=True)
    Path(args.output).write_text(json.dumps(observations, allow_nan=False))

if __name__ == '__main__':
    main()
