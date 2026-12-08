"""Phoneme alignment for voice-to-voice (English, local checkpoints only)."""
import ctypes as C
import json
import re
from pathlib import Path

from voice_phoneme_timing import phoneme_time_map


def align_phonemes(source, generated, phrases, model_path):
    import numpy as np
    import soundfile as sf
    import torch
    import torchaudio
    from transformers import AutoModelForCTC, AutoTokenizer

    def audio(path):
        data, rate = sf.read(path, dtype='float32', always_2d=True)
        mono = torch.from_numpy(data.mean(axis=1))
        if rate != 16000:
            mono = torchaudio.functional.resample(mono, rate, 16000)
        return mono

    source_data, generated_data = audio(source), audio(generated)
    source_bounds = [(p['start'], p['sourceEnd']) for p in phrases]
    output_bounds = [(p['outputStart'], p['outputEnd']) for p in phrases]
    tokenizer = AutoTokenizer.from_pretrained(model_path, local_files_only=True)
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    model = AutoModelForCTC.from_pretrained(model_path, local_files_only=True).to(device).eval()

    def bounds(spans, index, total):
        return ((spans[index-1][1] + spans[index][0]) / 2 if index else 0,
                (spans[index][1] + spans[index+1][0]) / 2 if index+1 < len(spans) else total)

    def align(data, start, end, tokens):
        chunk = data[round(start*16000):round(end*16000)].to(device).unsqueeze(0)
        if chunk.shape[-1] < 1600:
            return None
        with torch.inference_mode():
            logits = model(chunk).logits.log_softmax(dim=-1).cpu()
        sequence, scores = torchaudio.functional.forced_align(logits, torch.tensor([tokens], dtype=torch.int32), blank=tokenizer.pad_token_id)
        spans = torchaudio.functional.merge_tokens(sequence[0], scores[0].exp())
        if len(spans) != len(tokens) or any(int(span.token) != token for span, token in zip(spans, tokens)):
            return None
        scale = (end - start) / logits.shape[1]
        return [{'start': start + span.start*scale, 'end': start + span.end*scale, 'confidence': float(span.score)} for span in spans]

    rows = []
    for i, phrase in enumerate(phrases):
        tokens = []
        for word in phrase['text'].split():
            word = re.sub(r"[^a-zA-Z']", '', word)
            if not word:
                continue
            ids = tokenizer(word, add_special_tokens=False).input_ids
            if not ids or tokenizer.unk_token_id in ids:
                tokens = []
                break
            tokens.extend(ids)
        if not tokens:
            continue
        try:
            src = align(source_data, *bounds(source_bounds, i, len(source_data)/16000), tokens)
            out = align(generated_data, *bounds(output_bounds, i, len(generated_data)/16000), tokens)
        except (ValueError, RuntimeError):
            continue
        if src is not None and out is not None:
            rows.extend({'source': a, 'generated': b} for a,b in zip(src,out))
    return rows


def stretch_with_map(audio_path, output_path, mapping):
    import numpy as np
    import soundfile as sf
    audio, rate = sf.read(audio_path, dtype='float32', always_2d=True)
    frames, channels = audio.shape
    lib = C.CDLL('librubberband.so.3')
    uint, ptr, floats = C.c_uint, C.c_void_p, C.POINTER(C.c_float)
    def sig(name, result, args):
        fn = getattr(lib, name); fn.restype = result; fn.argtypes = args; return fn
    new = sig('rubberband_new', ptr, [uint,uint,C.c_int,C.c_double,C.c_double])
    delete = sig('rubberband_delete', None, [ptr])
    expected = sig('rubberband_set_expected_input_duration', None, [ptr,uint])
    maxsize = sig('rubberband_set_max_process_size', None, [ptr,uint])
    keymap = sig('rubberband_set_key_frame_map', None, [ptr,uint,C.POINTER(uint),C.POINTER(uint)])
    study = sig('rubberband_study', None, [ptr,C.POINTER(floats),uint,C.c_int])
    process = sig('rubberband_process', None, [ptr,C.POINTER(floats),uint,C.c_int])
    available = sig('rubberband_available', C.c_int, [ptr])
    retrieve = sig('rubberband_retrieve', uint, [ptr,C.POINTER(floats),uint])
    target_frames = round(mapping['output'][-1] * rate)
    state = new(rate,channels,0x00010000|0x01000000|0x02000000|0x20000000,target_frames / frames,1.)
    if not state:
        raise RuntimeError('Cannot initialize Rubber Band.')
    try:
        expected(state,frames); maxsize(state,4096)
        before = np.rint(np.array(mapping['input'][1:-1])*rate).astype(np.uint32)
        after = np.rint(np.array(mapping['output'][1:-1])*rate).astype(np.uint32)
        keymap(state,len(before),before.ctypes.data_as(C.POINTER(uint)),after.ctypes.data_as(C.POINTER(uint)))
        data = [np.ascontiguousarray(audio[:,i]) for i in range(channels)]
        def pointers(arrays, offset):
            return (floats*len(arrays))(*[a[offset:].ctypes.data_as(floats) for a in arrays])
        for pos in range(0,frames,4096):
            n=min(4096,frames-pos); study(state,pointers(data,pos),n,int(pos+n==frames))
        parts=[]
        for pos in range(0,frames,4096):
            n=min(4096,frames-pos); process(state,pointers(data,pos),n,int(pos+n==frames))
            while (count:=available(state)) > 0:
                out=[np.empty(count,dtype=np.float32) for _ in range(channels)]
                got=retrieve(state,pointers(out,0),count)
                if not got: break
                parts.append(np.stack([a[:got] for a in out],axis=1))
        result=np.concatenate(parts,axis=0)
        if len(result) != target_frames or not np.isfinite(result).all():
            raise ValueError('Retimed audio length or samples are invalid.')
        sf.write(output_path,result,rate,subtype='PCM_24')
    finally:
        delete(state)


def retime(source, generated, phrases, model_path, output):
    import soundfile as sf
    rows = align_phonemes(source, generated, phrases, model_path)
    info = sf.info(generated)
    source_info = sf.info(source)
    mapping = phoneme_time_map(rows, info.frames / info.samplerate,
                              target_duration=source_info.frames / source_info.samplerate)
    if mapping is None:
        return None
    stretch_with_map(generated, output, mapping)
    return {'anchors': mapping['anchors'], 'model': 'wav2vec2-lv-60-espeak-cv-ft'}


def main():
    import argparse
    parser = argparse.ArgumentParser(description='Align generated speech to source phonemes.')
    parser.add_argument('--request', required=True)
    parser.add_argument('--model-path', required=True)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    request = json.loads(Path(args.request).read_text(encoding='utf-8'))
    result = retime(request['source'], request['generated'], request['phrases'], args.model_path, args.output)
    print('XTUDIO_PHONEME_ALIGNMENT ' + json.dumps(result, allow_nan=False), flush=True)


if __name__ == '__main__':
    main()
