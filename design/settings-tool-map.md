# Settings tool map and implementation plan

**Review scope** — The catalog list, the page opened by a tool’s Options button, the installation check, shared runtime maintenance, and About. The catalog rows have already been compared with Figma. The outstanding design work is inside those rows.

## What breaks today

| Example | What the user encounters | Proposed correction |
| --- | --- | --- |
| DeepFilterNet | An installed tool opens to a nearly empty page. Its path, Repair and Uninstall all require opening Manage installation. | Show installation status, labeled location and available actions on first view. DeepFilterNet has no runtime selection field. |
| FLUX.2 | Estimated storage comes before setup status. A first-run note and the actual Conda blocker look equally urgent. Two green paths have icons but no labels. | Put the detected blocker and its recovery action first. Show runtime, model download behavior, estimated storage, installation folder and cache as distinct labeled facts. Use the warning treatment for a condition that needs attention. |
| Real-ESRGAN x4 Plus | One model’s Options shows its ID and estimate. An expander exposes runtime repair, two related paths and actions that affect every model. The missing model’s own Install action is absent from this view. | Give the model its own Install or Remove action and size. Give the Real-ESRGAN family one visible runtime-management entry, including explicitly scoped bulk actions. |
| About | The previous frontend reduced the credit list to a generic sentence. | Restored the approved nine entries, their roles and external resources, plus the Xtudio project and contributor links. |

## Where each setting belongs

| Catalog entry | Unit being managed | Facts and controls specific to that unit |
| --- | --- | --- |
| Core · FFmpeg, ImageMagick | Executable installation | Detection, executable path, managed or system origin when known, available update. FFmpeg checks the encoder and probe. Only expose removal where the app manages the installation. |
| Video · Real-ESRGAN | Runtime and individually installable models | Family owns runtime version, location, Vulkan check, runtime repair and operations affecting multiple models. Each child owns its model ID, installed size or download estimate, installation check and individual install/remove. |
| Video · RIFE | Runtime and individually installable interpolation models | Family owns shared executable and bulk model maintenance. Each model owns its installation and size. Use RIFE’s supported checks and operations. |
| Video · WAN | Two generation packages with separate installations | The family provides navigation and the installed count. Wan 2.1 and 2.2 each own their Python runtime, model readiness, cache, storage and supported setup/repair/removal actions. |
| Video · FaceFusion | Tool installation with an execution provider | Show selected ONNX runtime, detected providers, readiness, and actionable provider warnings. Keep package updates with FaceFusion. |
| Image · VOSR | Upscaler environment and shared model files | Show environment path, model path, model readiness and CUDA readiness. Present install/repair progress and cancellation in context. Skin Enhance stays a separate workspace tool. |
| Image · FLUX.2 | Generation environment and weight cache | Distinguish runtime readiness, hardware readiness and weights fetched on first use. Label both paths. Open the appropriate setup destination for a detected prerequisite. |
| Image · OxiPNG, libavif, libwebp, MozJPEG | One codec per row | Show its function, detected executable, installed size or estimate when known, and the operations available for that codec. |
| Audio · DeepFilterNet | CPU executable with a built-in model | Show detected state, installation folder and package actions. |
| Audio · BANDIT | Selected CPU or CUDA environment plus a shared checkpoint | Show selected and active runtime, checkpoint readiness, and installation folder. A runtime change names the device it will configure. Preserve the checkpoint authors and attribution. |
| Audio · WhisperX | Transcription environment, models and optional speaker detection | Show processing device, selected model, alignment language and storage. Speaker setup keeps its model conditions, credential state and setup action together. Distinguish removing the runtime from removing downloaded models. |
| Settings · Runtimes / Devices / Folders | Cross-workspace resources | Runtimes owns Git, Miniforge, CUDA and cuDNN paths and library checks. Devices owns the preferred processing device. Folders owns default output and temporary paths. A tool can link here to resolve a prerequisite. |
| Settings · About | Product identity and attribution | Project, contributors, third-party projects and licensing links from the approved frame. Credits are reachable regardless of the user’s installed packages. |

## One layout for tool details

1. **Identity and state.** Show the tool or model name, a one-line purpose, and installation state. If setup is blocked, name the prerequisite and put the recovery action beside it. Distinguish unchecked, missing, and failed checks.
2. **Configuration.** Show editable settings that apply to this tool, such as BANDIT’s runtime. Omit the section when there are none.
3. **Installation facts.** Use the same label/value rows for version, installed size or estimated download, and clearly named locations. Paths wrap in monospace. Only show information the app can establish.
4. **Actions and feedback.** Put the applicable install, check, update or repair action in one place. Name the scope of removal explicitly. Show progress or failure beside the action that started it, with retry where supported. Returning to the catalog restores the tab, family, and scroll position.

The WAN, RIFE and Real-ESRGAN family dropdowns reveal **members**. Opening an individual member shows its basic information immediately. A shared-runtime page is entered from the family, once. Logs remain available for lengthy diagnostic output.

## Delivery sequence

| Step | Deliverable | Acceptance check |
| --- | --- | --- |
| 1 · Figma | Revise the existing DeepFilterNet installed, FLUX.2 blocked and Real-ESRGAN model states. Add the family runtime view, using the existing Settings shell, variables and buttons. | From each detail page, identify what is installed, where it lives and what the next action affects without opening another disclosure. From x4 Plus, installing or removing one model is distinct from changing the family runtime. |
| 2 · Shared frontend | Implement one detail layout and labeled facts list. Bind values and actions to each tool’s existing probes and setup operations. Render failure and retry from actual operation results. | A missing model offers Install from its own details. A failed check stays distinguishable from a missing install. Rechecking refreshes the same item. |
| 3 · Remaining packages | Apply the layout to the rest of the table. Preserve device selectors, model-specific setup, existing credits, and supported maintenance actions. | Check every catalog entry from Options and from its workspace setup blocker where one exists. Compare each populated detail view with its Figma counterpart. |
| 4 · Staging | Capture installed, missing, blocked/check-failed and in-progress examples at 1600×1000 and 1280×800. Exercise mutations with isolated test data. | No clipped paths, hidden basic facts, duplicate actions or cross-model removal. Verify keyboard return, the original scroll position, and all About credit entries. |

**Evidence.** The Settings implementation is in [the catalog components](../app/src/components/settings); installation operations are in [tool management](../app/src/hooks/use-tool-management.ts), [the native command handlers](../app/src-tauri/src/lib.rs), [Real-ESRGAN](../app/src-tauri/src/realesrgan.rs) and [audio models](../app/src-tauri/src/audio_models.rs). The existing Figma references are [Video catalog](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=250-576), [Image catalog](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=250-699), [Audio catalog](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=250-786) and [About and credits](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=310-6090).
