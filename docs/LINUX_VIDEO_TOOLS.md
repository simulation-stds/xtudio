# Linux FaceSwap and interpolation

FaceSwap (FaceFusion) and Interpolate (RIFE) have Linux runtime management under
**Settings → Tool catalog → Video**. Processing options remain in their video
workspace left sidebar.

## Shared installation

Both tools use Xtudio's configured per-user runtime store, including the
`runtime-root` setting under the XDG configuration directory. Verified generations
are shared across checkouts and selected through atomic active-generation
pointers. Setup/repair publishes only after checks pass, so a failed installation
does not replace the active runtime. Running jobs keep their selected generation.
A store-wide operation lock prevents conflicting installs, checks and jobs.

**Remove from this project** disconnects the current checkout's runtime selection;
shared generations remain for other projects. Installing again reconnects it.
RIFE models can be added separately. Removing a model publishes a new model set
instead of deleting weights from an active generation. Removing the last model
disconnects the project. This follows the existing runtime store's safe retention
behavior; these controls do not garbage-collect historical generations.

## FaceSwap

Linux installs pinned FaceFusion **3.3.2**, Python **3.12** managed by uv, and one
provider: CPU (`default`), NVIDIA CUDA, or Intel OpenVINO. Conda, system Python
changes and administrator access are not required. CUDA installs ONNX Runtime's
CUDA/cuDNN extras into the isolated environment and preloads them before inference.
A synthetic ONNX inference with fallback disabled verifies GPU providers before
activation; enumeration alone does not count as readiness. The headless command
is also checked. GPU drivers remain system-managed. System FFmpeg and curl are
required; missing prerequisites produce a setup error.

FaceFusion's source ZIP is verified against the pinned SHA-256. The upstream
requirements are retained with the selected ONNX Runtime distribution substituted.
Face model assets download on first processing; their storage lives alongside the
shared FaceFusion runtime and is reused during repair. Setup does not claim that
all face weights have already downloaded. Runtime checks do not perform a full
face swap. First-use model downloads require network access.

The left sidebar selects the source face and processor preset, with the installed
verified provider shown. Switch provider packages in Settings. Processing trims
the target selection, invokes FaceFusion headlessly, and publishes output only
after success. Job state and temporary frames use disposable directories.

## Interpolate

Linux uses the official **RIFE NCNN Vulkan 20221029 x86-64** portable archive,
verified by SHA-256. Python, CUDA and PyTorch are not required for RIFE. The archive
is approximately 411 MB and includes multiple models; only selected models are
activated. Adding a model retains installed ones. `rife-v4.0` maps to upstream's
`rife-v4` directory. CPU inference verifies each new installation. GPU processing
needs a working system Vulkan driver. Unsupported architectures fail explicitly.

Before frame extraction, the job validates the selected model, finite frame rate,
nonempty selection, multiplier (2×, 4× or 8×), device, thread counts and encoding
settings. Frames are extracted as PNGs. Each doubling pass must produce a complete
numbered PNG sequence at the expected count before the next stage can proceed.
The final video uses the source frame rate multiplied by the chosen factor;
variable-frame-rate inputs are rebuilt at the reported average rate.

MP4 output uses H.264 and AAC, including when source audio is PCM or another codec
that cannot be copied into MP4. Silent inputs are supported. Odd frame dimensions
are padded for H.264 compatibility. Temporary frames are owned by an RAII temp
directory and removed on success, failure and cancellation. Existing output files
are preserved by the shared staged-export publisher.

## Verification

Native regression tests cover invalid requests, missing/corrupt intermediate
frames, PCM-to-AAC conversion, silent export, download integrity and provider/model
contracts. Existing runtime-store tests cover interrupted installation and staged
publication. Optional integration tests use `XTUDIO_RIFE_PACKAGE` to check real
2×/4×/8× frame sequences and `XTUDIO_FACE_PYTHON` to check real ONNX CPU inference.
CUDA/OpenVINO and full face-swap media output require their own hardware/model
fixtures; they are not covered by the CPU-only integration tests.

## Low-load NVIDIA verification

`scripts/verify_linux_video_gpu.py` exercises prepared runtimes with public fixture
paths, without installing packages or changing the selected runtime. It runs RIFE
on two 32×32 frames, then exports a one-second H.264 MP4. FaceSwap runs for one
second at 2 FPS, using `inswapper_128_fp16`, a 128×128 pixel boost, no enhancement,
box masking, one worker/queue and strict memory management. All upstream model
and content checks remain enabled. Mandatory first-use model downloads are larger
than these tiny inputs.

Example (substitute prepared runtime/fixture locations):

```sh
python3 scripts/verify_linux_video_gpu.py \
  --rife-package /path/to/rife-package --vulkan-device 1 \
  --face-python /path/to/cuda-env/bin/python --face-repo /path/to/facefusion \
  --source-face /path/to/public-source.jpg --target-video /path/to/public-target.mp4 \
  --output-dir /path/to/new-test-output
```

The report records output streams, duration, actual swap calls, sampled GPU
memory and ONNX Runtime kernel providers. A pass requires profiled CUDA kernels
from the swapper itself; listing CUDA as an available provider is insufficient.
Vulkan and CUDA device numbers are independent. On the tested hybrid laptop,
Radeon is Vulkan device 0, RTX 4070 Laptop GPU is Vulkan device 1, and that NVIDIA
GPU is CUDA device 0. No Vulkan driver override is needed.

For native integration coverage, set `XTUDIO_RIFE_DEVICE=1` alongside
`XTUDIO_RIFE_PACKAGE` to run the real 2×/4×/8× sequence test on that Vulkan GPU.
`real_cuda_provider_runs_inference` accepts `XTUDIO_FACE_CUDA_PYTHON` and performs
an ONNX CUDA inference with CPU fallback disabled.

### NVIDIA result — 2026-12-04

Verified on an NVIDIA GeForce RTX 4070 Laptop GPU (8 GB), driver 595.99.02:

- Native CUDA provider inference passed with CPU fallback disabled.
- Native RIFE 2×/4×/8× sequence tests passed using Vulkan device 1.
- The tiny interpolation MP4 contained 4 frames at 4 FPS and lasted 1 second.
  An additional NVIDIA-generated frame export preserved PCM-source audio as AAC.
- Full FaceSwap export contained 2 swapped frames at 2 FPS and lasted 1 second.
  Instrumentation counted 2 actual face-swap calls and 522 CUDA swapper kernel
  events, rather than merely detecting an available CUDA provider.
- The low-load FaceSwap command finished in about 5.7 seconds including runtime
  startup (upstream reported about 3 seconds of processing). Peak sampled NVIDIA
  memory across the smoke test was 2697 MiB. This is a tiny-fixture check, not a
  performance estimate for full-resolution media.

No additional GPU runtime errors were found at these settings. The existing
product provider and export paths needed no functional changes; explicit GPU
regression coverage and a repeatable profiled export test were added. Public
FaceFusion sample media was used. No personal media or existing selected runtime
was changed, and the branch was not merged. CUDA/OpenVINO behavior on other
hardware remains outside this run's coverage.
