"""Generate and align Qwen phrases from an already aligned transcript.

This worker is intentionally independent of the model installer and its hash.
It accepts a JSON request on stdin and writes a mono 24 kHz WAV and timing
metadata to caller-provided temporary paths.  The caller owns job cancellation
and atomic project publication.
"""
import argparse
import json
import math
import os
import subprocess
import tempfile
from pathlib import Path

from voice_to_voice_timing import phrases_from_words


def observation_for_phrase(phrase, analysis):
    """Match source delivery by time when transcript edits change phrase boundaries."""
    if not analysis:
        return {}
    def overlap(item):
        return max(0.0, min(phrase.end, float(item.get('end', 0))) - max(phrase.start, float(item.get('start', 0))))
    match = max(analysis, key=overlap)
    return match if overlap(match) > 0 else {}


def delivery_instruction(observation, analysis, user_instruction):
    """Use broad tags and relative phrase energy; neither guarantees expression."""
    import statistics
    emotions = {'HAPPY': 'happy', 'SAD': 'sad', 'ANGRY': 'angry', 'NEUTRAL': 'neutral', 'FEARFUL': 'fearful', 'DISGUSTED': 'disgusted', 'SURPRISED': 'surprised'}
    emotion = emotions.get(observation.get('emotion'))
    guidance = [f'Speak in a {emotion} tone.'] if emotion else []
    energies = [float(item.get('rms', 0)) for item in analysis if float(item.get('rms', 0)) > 0]
    energy = float(observation.get('rms', 0))
    if len(energies) >= 2 and energy > 0:
        ratio = energy / statistics.median(energies)
        if ratio < 0.7:
            guidance.append('Speak softly.')
        elif ratio > 1.4:
            guidance.append('Speak with a stronger voice.')
    if user_instruction.strip():
        guidance.append(user_instruction.strip())
    return ' '.join(guidance)


def run(request, model_path, output, ffmpeg):
    import numpy as np
    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel

    duration = float(request['duration'])
    phrases = phrases_from_words(request['words'], duration)
    if not phrases:
        raise ValueError('No transcribed speech was found in the selected source.')
    if len(phrases) > 200 or duration > 3600:
        raise ValueError('Choose an audio clip up to one hour and 200 phrases.')
    model_name = request['model']
    if model_name not in ('qwen_17', 'qwen_clone_17', 'qwen_clone_06'):
        raise ValueError('Choose a supported preset or cloned voice model.')
    torch.set_num_threads(4)
    model = Qwen3TTSModel.from_pretrained(str(model_path), device_map='cuda:0', dtype=torch.bfloat16, attn_implementation='sdpa')
    prompt = None
    if model_name.startswith('qwen_clone'):
        ref = Path(request.get('referencePath', ''))
        text = request.get('referenceText', '').strip()
        if not ref.is_file() or not text:
            raise ValueError('Choose a saved voice with its reference transcript.')
        prompt = model.create_voice_clone_prompt(ref_audio=str(ref), ref_text=text, x_vector_only_mode=False)
    samplerate = 24000
    mixed = np.zeros(math.ceil(duration * samplerate), dtype=np.float32)
    cursor = 0
    details = []
    analysis = request.get('analysis', [])
    with tempfile.TemporaryDirectory(prefix='voice-to-voice-', dir=str(Path(output).parent)) as scratch:
        for i, phrase in enumerate(phrases):
            end = phrases[i + 1].start if i + 1 < len(phrases) else duration
            slot = end - phrase.start
            if slot <= 0:
                raise ValueError('Speech segments overlap; review the transcript timing.')
            best = None
            for attempt in range(3):
                torch.manual_seed((int(request.get('seed', 42)) + i * 3 + attempt) % 2**32)
                kwargs = dict(text=phrase.text, language=request.get('language', 'English'), max_new_tokens=256, do_sample=True, non_streaming_mode=True)
                if prompt is not None:
                    kwargs['voice_clone_prompt'] = prompt
                    wavs, sr = model.generate_voice_clone(**kwargs)
                else:
                    kwargs['speaker'] = request.get('speaker', 'Ryan')
                    # Generic guidance only: a category is not an exact performance.
                    observation = observation_for_phrase(phrase, analysis)
                    kwargs['instruct'] = delivery_instruction(observation, analysis, request.get('instruction', ''))
                    wavs, sr = model.generate_custom_voice(**kwargs)
                if sr != samplerate:
                    raise ValueError('Unexpected generated audio sample rate.')
                audio = np.asarray(wavs[0], dtype=np.float32).reshape(-1)
                if len(audio) == 0 or not np.isfinite(audio).all():
                    raise ValueError('The model produced invalid audio.')
                candidate = (len(audio) / sr, audio)
                if best is None or abs(candidate[0] - (phrase.end - phrase.start)) < abs(best[0] - (phrase.end - phrase.start)):
                    best = candidate
                if candidate[0] <= slot:
                    best = candidate
                    break
            length, audio = best
            speed = max(1.0, length / slot)
            speed = min(speed, 1.25)
            if speed > 1.0:
                src = Path(scratch) / f'{i}-input.wav'
                dst = Path(scratch) / f'{i}-fitted.wav'
                sf.write(src, audio, samplerate, subtype='PCM_16')
                subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-y', '-i', str(src), '-filter:a', f'atempo={speed + 0.01:.6f}', '-c:a', 'pcm_s16le', str(dst)], check=True, capture_output=True)
                audio, sr = sf.read(dst, dtype='float32')
            offset = max(round(phrase.start * samplerate), cursor)
            cursor = offset + len(audio)
            if cursor > math.ceil((duration * 3 + 30) * samplerate):
                raise ValueError('Generated speech exceeded the timing extension limit.')
            if cursor > len(mixed):
                mixed = np.pad(mixed, (0, cursor - len(mixed)))
            fade = min(120, len(audio) // 2)
            if fade:
                audio[:fade] *= np.linspace(0, 1, fade)
                audio[-fade:] *= np.linspace(1, 0, fade)
            mixed[offset:offset + len(audio)] += audio
            details.append({'text': phrase.text, 'start': phrase.start, 'sourceEnd': phrase.end, 'outputStart': offset / samplerate, 'outputEnd': cursor / samplerate, 'speed': speed})
            print('Voice-to-voice: phrase %d/%d' % (i + 1, len(phrases)), flush=True)
    output = Path(output)
    sf.write(output, mixed, samplerate, subtype='PCM_16')
    return {'path': str(output), 'sourceDuration': duration, 'duration': len(mixed) / samplerate, 'maxStartShift': max((p['outputStart'] - p['start'] for p in details), default=0.0), 'phrases': details}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--model-path', required=True)
    parser.add_argument('--output', required=True)
    parser.add_argument('--ffmpeg', required=True)
    parser.add_argument('--request')
    args = parser.parse_args()
    request = json.loads(Path(args.request).read_text(encoding='utf-8')) if args.request else json.load(__import__('sys').stdin)
    result = run(request, Path(args.model_path), args.output, args.ffmpeg)
    print('XTUDIO_VOICE_TO_VOICE ' + json.dumps(result, allow_nan=False), flush=True)


if __name__ == '__main__':
    main()
