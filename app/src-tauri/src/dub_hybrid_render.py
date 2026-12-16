"""Generate and fit hybrid voices through the Translate audio worker."""
import gc
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile

import numpy as np
import soundfile as sf
from dub_hybrid_runtime import COSY, MOSS, synthesize
from dub_hybrid_timing import (RATE, accept_sync, pacing_budget, schedule, sync_candidates, text, word_count)


def trim(samples):
    active = np.flatnonzero(np.abs(samples) > .003)
    if not len(active):
        raise RuntimeError("A voice line returned silence. Try regenerating the line.")
    return samples[max(0, active[0]-480):active[-1]+481]


def spellout_references(request, destination, voices, read_cue, load_voice_model):
    """Reuse the same Qwen preset reference for both cloning engines."""
    import torch
    from qwen_tts import Qwen3TTSModel

    torch.set_num_threads(4)
    previous = Path(request["previous"]) if request.get("previous") else None
    language, ref_text = request["language"], request["referenceText"]
    refs = {}
    for variant, model_path in request["models"].items():
        model = None
        for speaker, voice in voices.items():
            if voice["model"] != variant:
                continue
            if voice.get("referencePath"):
                reference = Path(voice["referencePath"])
                digest = hashlib.sha256()
                with reference.open("rb") as stream:
                    digest.update(hashlib.file_digest(stream, "sha256").digest())
                refs[speaker] = (reference, voice["referenceText"], digest.hexdigest())
                continue
            data = "\0".join((str(model_path), voice["preset"], language, ref_text))
            digest = hashlib.sha256(data.encode()).hexdigest()
            reference = destination / (digest[:24] + "-hybrid-reference.wav")
            cached = previous / reference.name if previous is not None else None
            if cached is not None and read_cue(cached) is not None:
                shutil.copyfile(cached, reference)
            elif not reference.is_file():
                if model is None:
                    model = load_voice_model(Qwen3TTSModel.from_pretrained, model_path, torch)
                torch.manual_seed(42)
                wavs, sample_rate = model.generate_custom_voice(
                    text=ref_text, language=language, speaker=voice["preset"],
                    max_new_tokens=512, do_sample=False, non_streaming_mode=True,
                )
                if sample_rate != RATE:
                    raise RuntimeError("The preset reference returned an unexpected sample rate.")
                sf.write(reference, np.asarray(wavs[0]).reshape(-1), RATE)
            refs[speaker] = (reference, ref_text, digest)
        del model
        gc.collect()
        torch.cuda.empty_cache()
    return refs


def generate_takes(request, destination, refs, specs, read_cue, cache_key):
    root = Path(request["hybrid"])
    previous = Path(request["previous"]) if request.get("previous") else None
    cues = request["cues"]
    language = request["language"]
    ready = {}
    with tempfile.TemporaryDirectory(dir=destination, prefix="hybrid-takes-") as work:
        work = Path(work)
        for family in (COSY, MOSS):
            rows, paths = [], {}
            for i,(engine,frames) in specs.items():
                if family != engine:
                    continue
                cue = cues[i]
                voice = request["voices"][cue["speaker"]]
                reference, reference_text, digest = refs[cue["speaker"]]
                identity = f"{root}\0{family}\0{frames}\0{digest}\0{reference_text}"
                target = destination / cache_key(cue, voice, identity, language)
                found = read_cue(previous / target.name) if previous is not None else None
                if found is not None:
                    sf.write(target, found, RATE, subtype="FLOAT")
                    ready[i] = (found, True)
                    continue
                options = {"seed": (42 + cue["take"]) & 0x7fffffff}
                row = {"id": f"line-{i}", "text": text(cue), "voice_ref": str(reference), "options": options}
                if family == COSY:
                    options["template_name"] = "zero_shot"
                    row["reference_text"] = reference_text
                else:
                    options.update(language=language, duration_frames=frames)
                rows.append(row)
                paths[i] = target
            if not rows:
                continue
            synthesize(root, family, rows, work, request.get("dubDeviceOrder", []))
            for i,target in paths.items():
                native = work / f"line-{i}.wav"
                samples = read_cue(native)
                if samples is None:
                    raise RuntimeError(f"The hybrid runtime returned invalid audio for line {i+1}.")
                samples = trim(samples)
                sf.write(target, samples, RATE, subtype="FLOAT")
                native.unlink()
                ready[i] = (samples, False)
    return ready


def stretch(samples, limit, ffmpeg):
    if limit <= len(samples):
        return None
    target = len(samples) / limit
    for extra in (0, .018, .035):
        ratio = min(.995, target + extra)
        native = subprocess.run(
            [ffmpeg, "-nostdin", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1",
             "-i", "pipe:0", "-af", f"apad=pad_dur=0.1,atempo={ratio:.8f}", "-f", "f32le", "pipe:1"],
            input=samples.astype("<f4").tobytes(), capture_output=True, check=True,
        )
        clip = trim(np.frombuffer(native.stdout, dtype="<f4"))
        if len(samples) + .07 * RATE <= len(clip) <= limit:
            return clip
    return None


def render(request, destination, ffmpeg, read_cue, cache_key, load_voice_model, fade_edges):
    cues, duration = request["cues"], request["duration"]
    voices = request["voices"]
    specs = {i: ((COSY, 0) if cue["end"]-cue["start"] < 1.75 else
                 (MOSS, round((cue["end"]-cue["start"])*12.5))) for i,cue in enumerate(cues)}
    refs = spellout_references(request, destination, voices, read_cue, load_voice_model)
    takes = generate_takes(request, destination, refs, specs, read_cue, cache_key)
    if request.get("previews"):
        for i,(clip, _) in takes.items():
            sf.write(destination / f"preview-{i}.wav", clip, RATE, subtype="PCM_16")
        return {"clips": len(takes)}

    clips = [takes[i][0] for i in range(len(cues))]
    lengths = [len(c)/RATE for c in clips]
    starts = schedule(cues, lengths, duration)
    if starts is None:
        raise RuntimeError("Could not place all dubbed clips on the timeline.")
    _, allowance = pacing_budget(cues, starts, lengths, duration)
    paced = {}
    for i,extra in (allowance or {}).items():
        if extra <= .09:
            continue
        longer = stretch(clips[i], int((lengths[i]+extra) * RATE - 1), ffmpeg)
        if longer is not None:
            paced[i] = longer
    if paced:
        gains = {i: (len(clip)-len(clips[i]))/RATE for i,clip in paced.items()}
        offsets, plan = pacing_budget(cues, starts, lengths, duration, gains)
        if plan is not None:
            starts = offsets
            for i,clip in paced.items():
                clips[i] = clip
                lengths[i] = len(clip)/RATE
        else:
            paced.clear()

    rerendered = {}
    late, targets = sync_candidates(cues, starts, lengths, {i for i,(model,_) in specs.items() if model==COSY})
    if targets:
        try:
            candidates = generate_takes(request, destination, refs,
                                       {i:(MOSS, round(seconds*12.5)) for i,seconds in targets.items()}, read_cue, cache_key)
        except RuntimeError as error:
            print(f"Dub: keeping the original reads after a sync retry failed ({error}).", flush=True)
            candidates = {}
        for i,(samples,reused) in candidates.items():
            seconds = len(samples)/RATE
            if max(word_count(cues[i])/3.1, lengths[i]-.8) <= seconds <= lengths[i]-.10:
                rerendered[i] = (samples,reused)
        new_lengths = [len(rerendered[i][0])/RATE if i in rerendered else s for i,s in enumerate(lengths)]
        retimed = accept_sync(cues, starts, lengths, new_lengths, duration, late, rerendered)
        if retimed is not None:
            starts = retimed
            for i,(samples,reused) in rerendered.items():
                clips[i] = samples
                takes[i] = (samples,reused)
                paced.pop(i,None)
        else:
            rerendered.clear()

    frames = round(duration*RATE)
    placements = []
    end = 0
    for i,(start,clip) in enumerate(zip(starts,clips,strict=True)):
        start_frame = max(end,round(start*RATE))
        end = start_frame + len(clip)
        placements.append((start_frame,end))
    mixed = np.zeros(max(frames,end),dtype=np.float32)
    records = []
    for i,(cue, clip, (start,end)) in enumerate(zip(cues, clips, placements, strict=True)):
        clip = clip.copy()
        fade_edges(clip)
        mixed[start:end] = clip
        next_start = cues[i+1]["start"] if i+1<len(cues) else duration
        records.append({
            "id": cue["id"], "duration": len(takes[i][0])/RATE, "start": start/RATE, "end": end/RATE,
            "speed": len(takes[i][0])/len(clip), "overrun": max(0,end/RATE-next_start),
            "sourceOverlap": max(0,cues[i-1]["end"]-cue["start"]) if i else 0,
            "reused": takes[i][1], "voiceModel": MOSS if i in rerendered else specs[i][0],
            "paced": i in paced, "syncRetake": i in rerendered,
        })
    peak = float(np.max(np.abs(mixed)))
    if peak>.98:
        mixed *= .98/peak
    sf.write(destination/"dub.wav",mixed,RATE,subtype="PCM_16")
    return {"duration": len(mixed)/RATE, "cues": records}
