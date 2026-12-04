"""Wan 2.1 text-to-video worker for Xtudio's managed Linux runtime."""

import argparse
import json
import logging
import sys
from pathlib import Path


MODEL_ID = "Wan-AI/Wan2.1-T2V-1.3B"
MODEL_REVISION = "37ec512624d61f7aa208f7ea8140a131f93afc9a"


def probe(repository):
    sys.path.insert(0, str(repository))
    from wan.configs import WAN_CONFIGS
    from wan.text2video import WanT2V

    if "t2v-1.3B" not in WAN_CONFIGS or WanT2V is None:
        raise RuntimeError("The Wan 2.1 text-to-video pipeline is unavailable.")
    report_probe("Wan 2.1")


def configure_inference(offload_model):
    import torch
    import wan.modules.model as model_module
    import wan.modules.vae as vae_module
    import wan.text2video as text_to_video

    original_model = text_to_video.WanModel

    class BFloatWanModel(original_model):
        @classmethod
        def from_pretrained(cls, *args, **kwargs):
            return original_model.from_pretrained(
                *args, torch_dtype=torch.bfloat16, low_cpu_mem_usage=True, **kwargs
            )

    original_vae = text_to_video.WanVAE

    class BFloatWanVAE(original_vae):
        def __init__(self, *, vae_pth, device):
            super().__init__(vae_pth=vae_pth, device=device, dtype=torch.bfloat16)
            self.model.to(dtype=torch.bfloat16)
            if offload_model:
                offload_vae_cache(self.model)

    # These adapters are local to the single-job process. The pinned checkout remains intact.
    model_module.flash_attention = sdpa
    text_to_video.T5EncoderModel = mapped_t5_encoder()
    text_to_video.WanModel = BFloatWanModel
    text_to_video.WanVAE = BFloatWanVAE
    if offload_model:
        use_striped_convolutions(vae_module)


def generate(args):
    import torch

    if not torch.cuda.is_available():
        raise RuntimeError("Wan 2.1 needs a CUDA GPU. Choose Auto or an available NVIDIA device.")
    torch.set_num_threads(3)
    sys.path.insert(0, str(args.repo))
    from wan import WanT2V
    from wan.configs import WAN_CONFIGS
    from wan.utils.utils import cache_video

    configure_inference(args.offload_model)
    config = WAN_CONFIGS["t2v-1.3B"]
    print("Loading the Wan 2.1 text encoder and video model.", flush=True)
    pipeline = WanT2V(config, str(args.ckpt_dir), device_id=0, t5_cpu=args.t5_cpu)
    print(f"Generating {args.frame_num} frames at {args.size}.", flush=True)
    with torch.inference_mode():
        video = pipeline.generate(
            args.prompt, size=tuple(map(int, args.size.split("*"))), frame_num=args.frame_num,
            shift=8.0, sampling_steps=args.steps, guide_scale=args.guidance,
            seed=int(args.seed) if args.seed else -1, offload_model=args.offload_model,
        )
    saved = cache_video(
        video.unsqueeze(0), save_file=str(args.output), fps=config.sample_fps,
        nrow=1, normalize=True, value_range=(-1, 1), retry=1,
    )
    if saved is None or not args.output.is_file() or args.output.stat().st_size == 0:
        raise RuntimeError("Wan 2.1 could not encode the video.")
    print(json.dumps({"event": "saved", "output": str(args.output)}, ensure_ascii=False), flush=True)


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    setup = commands.add_parser("prepare")
    setup.add_argument("--model-path", type=Path, required=True)
    setup.add_argument("--manifest", type=Path, required=True)
    check = commands.add_parser("probe")
    check.add_argument("--repo", type=Path, required=True)
    run = commands.add_parser("run")
    for name in ("repo", "ckpt-dir", "output"):
        run.add_argument(f"--{name}", type=Path, required=True)
    for name in ("prompt", "size"):
        run.add_argument(f"--{name}", required=True)
    for name in ("frame-num", "steps"):
        run.add_argument(f"--{name}", type=int, required=True)
    run.add_argument("--guidance", type=float, required=True)
    run.add_argument("--seed", default="")
    run.add_argument("--offload-model", action="store_true")
    run.add_argument("--t5-cpu", action="store_true")
    args = parser.parse_args()
    if args.action == "prepare":
        prepare_weights(args.manifest, args.model_path, MODEL_ID, MODEL_REVISION)
    elif args.action == "probe":
        probe(args.repo)
    else:
        generate(args)


if __name__ == "__main__":
    main()
