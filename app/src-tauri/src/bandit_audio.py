"""Run the pinned Bandit v2 multilingual model on a 48 kHz WAV."""

from contextlib import ExitStack
import os
import sys
from pathlib import Path

import soundfile as sf
import torch
from bandit_infer import BanditSession


def separate(session, source, destination, block_seconds=60):
    stem_names = ("speech", "music", "effects")
    with ExitStack() as stack:
        audio = stack.enter_context(sf.SoundFile(source))
        rate = audio.samplerate
        # The upstream overlap-add handler keeps all window outputs on the GPU.
        # Infer bounded interiors with an eight-second context on both sides.
        # Integer-second boundaries retain the upstream one-second hop grid.
        context = 8 * rate
        block = block_seconds * rate
        stems = {
            name: stack.enter_context(sf.SoundFile(
                Path(destination) / f"{name}.wav", mode="w", samplerate=rate,
                channels=audio.channels, subtype="FLOAT",
            ))
            for name in stem_names
        }
        for start in range(0, audio.frames, block):
            end = min(start + block, audio.frames)
            read_start = max(0, start - context)
            read_end = min(audio.frames, end + context)
            audio.seek(read_start)
            samples = audio.read(read_end - read_start, dtype="float32", always_2d=True)
            result = session.infer(samples.T, sample_rate=rate)
            for name, output in stems.items():
                output.write(result[name][:, start - read_start:end - read_start].T)
            del result
            print(f"Separated {end / rate:.0f} / {audio.frames / rate:.0f} seconds", flush=True)


def main():
    checkpoint, digest, device, *audio_paths = sys.argv[1:]
    torch.set_num_threads(min(os.cpu_count() or 1, 4))
    with BanditSession(
        "v2-multi",
        family="v2",
        device=device,
        checkpoint_path=Path(checkpoint),
        checkpoint_sha256=digest,
    ) as session:
        if not audio_paths:
            return  # Installation probe validates that the weights load on the selected device.
        separate(session, *audio_paths)


if __name__ == "__main__":
    main()
