"""Wan 2.1 text-to-video worker for Xtudio's managed Linux runtime."""

import argparse
import hashlib
import importlib.metadata
import json
import logging
import sys
from pathlib import Path


MODEL_ID = "Wan-AI/Wan2.1-T2V-1.3B"
MODEL_REVISION = "37ec512624d61f7aa208f7ea8140a131f93afc9a"


def has_digest(path, expected):
    if not path.is_file():
        return False
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest() == expected


def prepare(manifest_path, model_path):
    from huggingface_hub import hf_hub_download

    manifest = json.loads(manifest_path.read_text())
    for name, digest in manifest.items():
        path = model_path / name
        print(f"Checking {name}", flush=True)
        if has_digest(path, digest):
            continue
        print(f"Downloading {name}", flush=True)
        hf_hub_download(
            MODEL_ID, name, revision=MODEL_REVISION, local_dir=model_path,
            force_download=path.exists(),
        )
        if not has_digest(path, digest):
            raise RuntimeError(f"Checksum verification failed for {name}.")


def probe(repository):
    import torch

    sys.path.insert(0, str(repository))
    from wan.configs import WAN_CONFIGS
    from wan.text2video import WanT2V

    if "t2v-1.3B" not in WAN_CONFIGS or WanT2V is None:
        raise RuntimeError("The Wan 2.1 text-to-video pipeline is unavailable.")
    cuda_available = torch.cuda.is_available()
    if cuda_available:
        query = torch.ones((1, 1, 4, 16), dtype=torch.bfloat16, device="cuda")
        torch.nn.functional.scaled_dot_product_attention(query, query, query)
        torch.cuda.synchronize()
    print(json.dumps({
        "ready": True,
        "cudaAvailable": cuda_available,
        "cudaName": torch.cuda.get_device_name(0) if cuda_available else "",
        "message": "Wan 2.1 Python runtime verified.",
        "versions": {
            name: importlib.metadata.version(name)
            for name in ("torch", "diffusers", "transformers", "accelerate")
        },
    }), flush=True)


def configure_inference(offload_model):
    import torch
    import wan.modules.model as model_module
    import wan.modules.vae as vae_module
    import wan.text2video as text_to_video
    from wan.modules.t5 import HuggingfaceTokenizer, T5EncoderModel, umt5_xxl

    def sdpa(q, k, v, k_lens=None, window_size=(-1, -1)):
        if window_size != (-1, -1):
            raise ValueError("This Wan model requires full attention.")
        mask = None
        if k_lens is not None and not torch.all(k_lens == k.shape[1]):
            mask = torch.arange(k.shape[1], device=k.device)[None, None, None, :] < (
                k_lens.to(k.device)[:, None, None, None]
            )
        out = torch.nn.functional.scaled_dot_product_attention(
            q.transpose(1, 2).to(v.dtype), k.transpose(1, 2).to(v.dtype),
            v.transpose(1, 2), attn_mask=mask,
        )
        return out.transpose(1, 2).contiguous().to(q.dtype)

    class MappedT5Encoder(T5EncoderModel):
        def __init__(self, text_len, dtype, device, checkpoint_path, tokenizer_path, shard_fn=None):
            if shard_fn is not None:
                raise ValueError("Xtudio's Wan worker runs on one GPU.")
            model = umt5_xxl(encoder_only=True, return_tokenizer=False, dtype=dtype, device="meta")
            model.load_state_dict(
                torch.load(checkpoint_path, map_location="cpu", mmap=True, weights_only=True),
                assign=True,
            )
            self.model = model.to(device=device, dtype=dtype).eval().requires_grad_(False)
            self.tokenizer = HuggingfaceTokenizer(
                name=tokenizer_path, seq_len=text_len, clean="whitespace"
            )

    original_model = text_to_video.WanModel

    class BFloatWanModel(original_model):
        @classmethod
        def from_pretrained(cls, *args, **kwargs):
            return original_model.from_pretrained(
                *args, torch_dtype=torch.bfloat16, low_cpu_mem_usage=True, **kwargs
            )

    original_vae = text_to_video.WanVAE

    class CpuFrameCache(list):
        def __setitem__(self, index, value):
            super().__setitem__(index, value.cpu() if torch.is_tensor(value) else value)

    def decode_conv_in_strips(self, tensor, cache=None):
        # Split the output into rows. Each strip includes the input rows needed
        # by its kernel, so adjacent strips match one full spatial convolution.
        if tensor.shape[-2] <= 128 or self.kernel_size[1] != 3 or self.stride[1] != 1:
            return original_conv_forward(self, tensor, cache)
        padding = list(self._padding)
        if cache is not None and padding[4] > 0:
            tensor = torch.cat((cache.to(tensor.device), tensor), dim=2)
            padding[4] -= cache.shape[2]
        tensor = torch.nn.functional.pad(tensor, padding)
        height = tensor.size(-2) - self.dilation[1] * (self.kernel_size[1] - 1)
        halo = tensor.size(-2) - height
        output = None
        for start in range(0, height, 64):
            end = min(start + 64, height)
            strip = self._conv_forward(tensor[..., start:end + halo, :], self.weight, self.bias)
            if output is None:
                output = strip.new_empty((*strip.shape[:-2], height, strip.size(-1)))
            output[..., start:end, :] = strip
        return output

    class BFloatWanVAE(original_vae):
        def __init__(self, *, vae_pth, device):
            super().__init__(vae_pth=vae_pth, device=device, dtype=torch.bfloat16)
            self.model.to(dtype=torch.bfloat16)
            if offload_model:
                clear_cache = self.model.clear_cache

                def clear_cpu_cache():
                    clear_cache()
                    self.model._feat_map = CpuFrameCache(self.model._feat_map)

                self.model.clear_cache = clear_cpu_cache

    # These adapters are local to the single-job process. The pinned checkout remains intact.
    model_module.flash_attention = sdpa
    text_to_video.T5EncoderModel = MappedT5Encoder
    text_to_video.WanModel = BFloatWanModel
    text_to_video.WanVAE = BFloatWanVAE
    if offload_model:
        original_conv_forward = vae_module.CausalConv3d.forward
        vae_module.CausalConv3d.forward = decode_conv_in_strips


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
        prepare(args.manifest, args.model_path)
    elif args.action == "probe":
        probe(args.repo)
    else:
        generate(args)


if __name__ == "__main__":
    main()
