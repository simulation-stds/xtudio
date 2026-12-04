"""Wan 2.2 image and text to video for the managed Linux runtime."""

import argparse
import logging
import sys
import types
from pathlib import Path

MODEL_ID = "Wan-AI/Wan2.2-TI2V-5B"
MODEL_REVISION = "921dbaf3f1674a56f47e83fb80a34bac8a8f203e"


def use_ti2v_package(repository):
    # The upstream package initializer imports speech and animation dependencies.
    # Load its actual TI2V modules without importing those unrelated pipelines.
    package = types.ModuleType("wan")
    package.__path__ = [str(repository / "wan")]
    sys.modules["wan"] = package


def probe(repository):
    use_ti2v_package(repository)
    from wan.configs.wan_ti2v_5B import ti2v_5B
    from wan.textimage2video import WanTI2V

    if ti2v_5B.sample_fps != 24 or WanTI2V is None:
        raise RuntimeError("The Wan 2.2 TI2V-5B pipeline is unavailable.")
    report_probe("Wan 2.2")


def configure_ti2v(offload_model, convert_dtype):
    import torch
    import wan.modules.model as model_module
    import wan.modules.vae2_2 as vae_module
    import wan.textimage2video as ti2v
    from accelerate import init_empty_weights
    from safetensors.torch import load_file

    original_model = ti2v.WanModel
    original_vae = ti2v.Wan2_2_VAE
    original_norm = vae_module.RMS_norm.forward
    original_upsample = vae_module.Upsample.forward
    block_dtype = torch.bfloat16 if convert_dtype else None

    def normalize_rows(layer, tensor):
        if not layer.channel_first or tensor.ndim < 4:
            return original_norm(layer, tensor)
        # Channel normalization does not mix pixels. Keep the reduction in
        # float32 without materializing a full float32 feature map.
        output = torch.empty_like(tensor, dtype=layer.gamma.dtype)
        for start in range(0, tensor.size(-2), 32):
            rows = slice(start, start + 32)
            output[..., rows, :] = original_norm(layer, tensor[..., rows, :].float())
        return output

    def upsample_bfloat16(layer, tensor):
        if layer.scale_factor == (2.0, 2.0) and layer.mode == "nearest-exact":
            return tensor.repeat_interleave(2, dim=-2).repeat_interleave(2, dim=-1)
        return original_upsample(layer, tensor)

    class StreamedBlock(torch.nn.Module):
        def __init__(self, layer):
            super().__init__()
            self.layer = layer

        def forward(self, x, **kwargs):
            # Keep the original file-backed tensors on the host. Temporary
            # device copies live only for this block's forward pass.
            parameters = {
                name: weight.to(device=x.device, dtype=block_dtype)
                for name, weight in self.layer.named_parameters()
            }
            return torch.func.functional_call(self.layer, parameters, (x,), kwargs)

    class StreamedBackbone(torch.nn.Module):
        def __init__(self, model):
            super().__init__()
            self.model = model
            self.model.blocks = torch.nn.ModuleList(StreamedBlock(block) for block in model.blocks)

        def forward(self, *args, **kwargs):
            return self.model(*args, **kwargs)

        def to(self, device):
            # Wan requests a whole-model move before sampling and decoding.
            for name, layer in self.model.named_children():
                if name != "blocks":
                    layer.to(device)
            return self

        def cpu(self):
            return self.to("cpu")

    class MappedBackbone(original_model):
        @classmethod
        def from_pretrained(cls, directory):
            directory = Path(directory)
            with init_empty_weights():
                config = original_model.load_config(directory)
                model = original_model.from_config(config)
            index = directory / "diffusion_pytorch_model.safetensors.index.json"
            files = sorted(set(json.loads(index.read_text())["weight_map"].values()))
            weights = {}
            for file in files:
                weights.update(load_file(directory / file, device="cpu"))
            model.load_state_dict(weights, assign=True)
            model.eval().requires_grad_(False)
            if offload_model:
                return StreamedBackbone(model)
            if block_dtype is not None:
                model.blocks.to(dtype=block_dtype)
            return model

    class LowMemoryVAE(original_vae):
        def __init__(self, *, vae_pth, device):
            super().__init__(vae_pth=vae_pth, device="cpu", dtype=torch.bfloat16)
            self.scale = [value.to(device) for value in self.scale]
            self.model.to(device=device, dtype=torch.bfloat16)
            if offload_model:
                offload_vae_cache(self.model)

        def encode(self, videos):
            print("Encoding reference image.", flush=True)
            return super().encode(videos)

        def decode(self, latents):
            print("Decoding video frames.", flush=True)
            if offload_model:
                # This job has already encoded its reference. Release the
                # encoder so its weights do not compete with decoded frames.
                self.model.encoder.to("meta")
                torch.cuda.empty_cache()
            return super().decode(latents)

    model_module.flash_attention = sdpa
    ti2v.T5EncoderModel = mapped_t5_encoder()
    ti2v.WanModel = MappedBackbone
    ti2v.Wan2_2_VAE = LowMemoryVAE
    if offload_model:
        use_striped_convolutions(vae_module)
        vae_module.RMS_norm.forward = normalize_rows
        vae_module.Upsample.forward = upsample_bfloat16


def generate(args):
    import torch
    from PIL import Image, ImageOps

    if not torch.cuda.is_available():
        raise RuntimeError("Wan 2.2 needs a CUDA GPU. Choose Auto or an available NVIDIA device.")
    total_vram = torch.cuda.get_device_properties(0).total_memory
    # Advertised GPU size includes memory unavailable to the process.
    if total_vram < 22 * 1024**3 and not (args.offload_model and args.t5_cpu):
        raise RuntimeError("Enable Offload model and T5 on CPU for Wan 2.2 on this GPU.")
    torch.set_num_threads(3)
    use_ti2v_package(args.repo)
    from wan.configs.wan_ti2v_5B import ti2v_5B
    from wan.textimage2video import WanTI2V
    from wan.utils.utils import save_video

    size = tuple(map(int, args.size.split("*")))
    image = None
    if args.image:
        with Image.open(args.image) as source:
            image = ImageOps.pad(ImageOps.exif_transpose(source).convert("RGB"), size, color="black")

    configure_ti2v(args.offload_model, args.convert_model_dtype)
    print("Loading the Wan 2.2 text encoder and video model.", flush=True)
    pipeline = WanTI2V(ti2v_5B, str(args.ckpt_dir), device_id=0, t5_cpu=args.t5_cpu)
    print(f"Generating {args.frame_num} frames at {args.size}.", flush=True)
    with torch.inference_mode():
        video = pipeline.generate(
            args.prompt, img=image, size=size, max_area=size[0] * size[1],
            frame_num=args.frame_num, shift=ti2v_5B.sample_shift,
            sampling_steps=args.steps, guide_scale=args.guidance,
            seed=int(args.seed) if args.seed else -1, offload_model=args.offload_model,
        ).cpu()
    save_video(
        video.unsqueeze(0), save_file=str(args.output), fps=ti2v_5B.sample_fps,
        nrow=1, normalize=True, value_range=(-1, 1),
    )
    if not args.output.is_file() or args.output.stat().st_size == 0:
        raise RuntimeError("Wan 2.2 could not encode the video.")
    print(json.dumps({"event": "saved", "output": str(args.output)}, ensure_ascii=False), flush=True)


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description="Run the managed Wan 2.2 pipeline.")
    commands = parser.add_subparsers(dest="action", required=True)
    setup = commands.add_parser("prepare")
    setup.add_argument("--model-path", type=Path, required=True)
    setup.add_argument("--manifest", type=Path, required=True)
    check = commands.add_parser("probe")
    check.add_argument("--repo", type=Path, required=True)
    run = commands.add_parser("run")
    for name in ("repo", "ckpt-dir", "output"):
        run.add_argument(f"--{name}", type=Path, required=True)
    run.add_argument("--image", type=Path)
    for name in ("prompt", "size"):
        run.add_argument(f"--{name}", required=True)
    for name in ("frame-num", "steps"):
        run.add_argument(f"--{name}", type=int, required=True)
    run.add_argument("--guidance", type=float, required=True)
    run.add_argument("--seed", default="")
    for name in ("offload-model", "convert-model-dtype", "t5-cpu"):
        run.add_argument(f"--{name}", action="store_true")
    args = parser.parse_args()
    if args.action == "prepare":
        prepare_weights(args.manifest, args.model_path, MODEL_ID, MODEL_REVISION)
    elif args.action == "probe":
        probe(args.repo)
    else:
        generate(args)


if __name__ == "__main__":
    main()
