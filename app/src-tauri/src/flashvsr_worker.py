"""Adapter for the pinned FlashVSR+ v1 inference runner."""
import argparse
import json
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--probe", action="store_true")
    parser.add_argument("--input", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--width", type=int)
    parser.add_argument("--height", type=int)
    parser.add_argument("--decoding", choices=["segmented", "full"])
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    code = root / "code"
    sys.path[:0] = [str(code), str(code / "operators/flashvsr_attn")]

    import cv2
    import imageio.v2 as imageio
    import numpy as np
    import torch
    from PIL import Image, ImageOps

    import inference.output as video_output
    import inference.pipeline as pipeline_module
    import inference.preprocessing.input as video_input
    from inference import InferenceRequest, build_inference_pipeline
    from inference.loading import ComponentFactories
    from inference.loading.loader import dtype_from_name
    from inference.presets import model_paths_for_mode, stream_config_for_mode
    from flashvsr_attn import stream_block_sparse_attention
    from model_io import load_checkpoint_file, normalize_key
    from models import BlockReplacementConfig, FlashVSRModelConfig, LQProjectionConfig, build_model
    from safetensors import safe_open

    torch.set_num_threads(2)
    cv2.setNumThreads(1)
    if not torch.cuda.is_available():
        raise RuntimeError("FlashVSR requires an NVIDIA CUDA device.")
    torch.cuda.set_device(0)
    if args.probe:
        q = torch.ones((1, 1, 1, 128, 128), device="cuda", dtype=torch.bfloat16)
        mask = torch.ones((1, 1, 1, 1), device="cuda", dtype=torch.bool)
        result = stream_block_sparse_attention(q, q, q, mask)
        print(json.dumps({"cuda": bool(torch.isfinite(result).all().item()), "triton": True}), flush=True)
        return

    width, height = args.width, args.height
    aligned_w, aligned_h = (width + 127) // 128 * 128, (height + 127) // 128 * 128

    def resize_and_pad(frames, engine_height, engine_width, *, resample=Image.Resampling.BICUBIC):
        if (engine_width, engine_height) != (aligned_w, aligned_h):
            raise ValueError("Unexpected FlashVSR tensor dimensions")
        resized = np.stack([
            np.asarray(ImageOps.pad(Image.fromarray(frame), (width, height), method=resample))
            for frame in frames
        ])
        return np.pad(resized, ((0, 0), (0, aligned_h - height), (0, aligned_w - width), (0, 0)), mode="edge")

    class LosslessWriter(video_output.IncrementalVideoWriter):
        def __init__(self, path, fps, *, preset="veryfast"):
            self.destination = Path(path)
            self.fps = float(fps)
            self.writer = imageio.get_writer(
                str(path), format="FFMPEG", mode="I", fps=self.fps,
                codec="libx264", pixelformat="yuv444p", macro_block_size=None,
                output_params=["-preset", "ultrafast", "-qp", "0", "-threads", "2"],
            )
            self.frame_count = 0
            self.first_frame = None

    # Both the segmented and full-clip paths use the same frame preprocessor
    # and writer. The final crop/encode happens in Xtudio's FFmpeg stage.
    video_input.pil_center_crop_resize = resize_and_pad
    video_output.IncrementalVideoWriter = LosslessWriter
    pipeline_module.IncrementalVideoWriter = LosslessWriter
    config = stream_config_for_mode(
        "v1", decode_every=4 if args.decoding == "segmented" else "auto",
        tiny_decoder_mode="serial", attn_kernel="triton_block_sparse",
    )
    # Pinned buffers keep released attention caches resident across segments.
    # Pageable buffers keep long and higher-resolution jobs within host RAM.
    config.stream_cache_pin_memory = False
    paths = model_paths_for_mode(code, "v1")
    paths.dit = str(root / "weights/diffusion_pytorch_model_streaming_dmd.safetensors")
    paths.lq_projection = str(root / "weights/LQ_proj_in.ckpt")
    paths.tiny_decoder = str(root / "weights/TCDecoder.ckpt")
    def load_denoiser(config, checkpoint):
        # Build on meta and place each mapped weight directly on the GPU. The
        # default loader creates a full FP32 model on the CPU before loading it.
        with torch.device("meta"):
            model = build_model(FlashVSRModelConfig(
                attention=config.attention_config(),
                lq_projection=LQProjectionConfig(enabled=True, num_injection_layers=config.lq_projection_layers),
                replacement=BlockReplacementConfig(layers=config.replacement_layers),
            ))
        expected = model.state_dict()
        weights = {}
        dtype = dtype_from_name(config.dtype)
        prefix = "LQ_proj_in."

        def add_weight(key, tensor):
            if key in expected and expected[key].shape == tensor.shape:
                weights[key] = tensor.to(device=config.device, dtype=dtype)

        with safe_open(checkpoint, framework="pt", device="cpu") as source:
            for name in source.keys():
                key = normalize_key(name)
                if key in expected and not key.startswith(prefix):
                    add_weight(key, source.get_tensor(name))
        for name, tensor in load_checkpoint_file(paths.lq_projection).items():
            add_weight(prefix + normalize_key(name).removeprefix(prefix), tensor)
        model.load_state_dict(weights, assign=True, strict=True)
        return model

    print("Loading FlashVSR v1.1", flush=True)
    pipeline = build_inference_pipeline(config, paths, factories=ComponentFactories(denoiser=load_denoiser))
    result = pipeline.infer(
        InferenceRequest(input_path=args.input, output_path=args.output, width=aligned_w, height=aligned_h),
        progress=lambda message: print(message, flush=True),
    )
    if result.frames <= 0 or not args.output.is_file():
        raise RuntimeError("FlashVSR returned no frames")
    if result.frames != int(result.metadata.get("source_frames", result.frames)):
        raise RuntimeError("FlashVSR returned a different number of frames than it read")


if __name__ == "__main__":
    main()
