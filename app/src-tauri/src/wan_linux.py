"""Shared Linux Wan weight verification and low-memory operators."""

import hashlib
import importlib.metadata
import json


def has_digest(path, expected):
    if not path.is_file():
        return False
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest() == expected


def prepare_weights(manifest_path, model_path, model_id, revision):
    from huggingface_hub import hf_hub_download

    manifest = json.loads(manifest_path.read_text())
    for name, digest in manifest.items():
        path = model_path / name
        print(f"Checking {name}", flush=True)
        if has_digest(path, digest):
            continue
        print(f"Downloading {name}", flush=True)
        hf_hub_download(
            model_id, name, revision=revision, local_dir=model_path,
            force_download=path.exists(),
        )
        if not has_digest(path, digest):
            raise RuntimeError(f"Checksum verification failed for {name}.")


def report_probe(label):
    import torch

    cuda_available = torch.cuda.is_available()
    if cuda_available:
        query = torch.ones((1, 1, 4, 16), dtype=torch.bfloat16, device="cuda")
        torch.nn.functional.scaled_dot_product_attention(query, query, query)
        torch.cuda.synchronize()
    print(json.dumps({
        "ready": True,
        "cudaAvailable": cuda_available,
        "cudaName": torch.cuda.get_device_name(0) if cuda_available else "",
        "message": f"{label} Python runtime verified.",
        "versions": {
            name: importlib.metadata.version(name)
            for name in ("torch", "diffusers", "transformers", "accelerate")
        },
    }), flush=True)


def sdpa(q, k, v, k_lens=None, window_size=(-1, -1)):
    import torch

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

def mapped_t5_encoder():
    import torch
    from wan.modules.t5 import HuggingfaceTokenizer, T5EncoderModel, umt5_xxl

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

    return MappedT5Encoder


def offload_vae_cache(model):
    import torch

    class CpuFrameCache(list):
        def __setitem__(self, index, value):
            super().__setitem__(index, value.cpu() if torch.is_tensor(value) else value)

    clear_cache = model.clear_cache

    def clear_cpu_cache():
        clear_cache()
        model._feat_map = CpuFrameCache(model._feat_map)

    model.clear_cache = clear_cpu_cache


def use_striped_convolutions(vae_module):
    import torch

    original_conv_forward = vae_module.CausalConv3d.forward

    def decode_conv_in_strips(self, tensor, cache=None):
        # Split the output into rows. Each strip includes the input rows needed
        # by its kernel, so adjacent strips match one full spatial convolution.
        if tensor.shape[-2] <= 128 or self.kernel_size[1] != 3 or self.stride[1] != 1:
            return original_conv_forward(self, tensor, cache)
        left, right, top, bottom, before, after = self._padding
        halo = self.dilation[1] * (self.kernel_size[1] - 1)
        input_height = tensor.size(-2)
        height = input_height + top + bottom - halo
        use_cache = cache is not None and before > 0
        if use_cache:
            before -= cache.shape[2]

        output = None
        for start in range(0, height, 64):
            end = min(start + 64, height)
            first = start - top
            last = end + halo - top
            rows = slice(max(0, first), min(input_height, last))
            strip = tensor[..., rows, :]
            if use_cache:
                strip = torch.cat((cache[..., rows, :].to(tensor.device), strip), dim=2)
            strip = torch.nn.functional.pad(
                strip, (left, right, max(0, -first), max(0, last - input_height), before, after)
            )
            strip = self._conv_forward(strip, self.weight, self.bias)
            if output is None:
                output = strip.new_empty((*strip.shape[:-2], height, strip.size(-1)))
            output[..., start:end, :] = strip
        return output

    vae_module.CausalConv3d.forward = decode_conv_in_strips
