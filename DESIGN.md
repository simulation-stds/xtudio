---
name: Xtudio
description: Shared interface and design handoff for Xtudio desktop.
---

# Xtudio desktop design guide

## Overview

Xtudio is a desktop workspace for Video, Image, and Audio. Use [the Figma tool index](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=84-4013) to find the working journey and [the Design System](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=93-777) for masters and states. Keep related states and popovers beside their journey.

Use the [design registry](design/registry.md) to look up exact frame links by tool or state, find the shared React components, and check open differences between the design and app. Keep the Figma index and registry current when a design reference changes.

Use approved frames and shared masters for layout and interaction. Use Graphify, source, and the running app to verify what tools do, including dependencies, availability, ranges, job progress, and recovery. A screen on the working page can still be a proposal. Mark new states **In review** or **Exploration** until approved, and link the approved frame in the implementation task. If the code and Figma differ, record the mismatch and get a decision on any proposed change to the approved pattern.

## Colors and typography

Bind Figma instances to the existing semantic variables and text styles. In code, use [the shared tokens](app/src/App.css) and existing component variants. Use Roboto for UI text and Roboto Mono for timecodes, durations, and paths. Keep dark text on lime primary buttons through hover and press. Use the destructive variant for remove, uninstall, and clear actions.

## Layout

Use 1600 × 1000 as the main reference and check 1280 × 800. The workspace inspector uses the shared 296 px token. Let settings content scroll independently of the footer so the file name and primary action stay visible. Use Auto Layout in Figma and flexible sizing in code so labels, values, and long paths have room to wrap.

## Elevation and depth

Use the shared translucent fill and background blur on menus and popovers. Apply the same treatment to controls placed over media. Code uses `--app-preview-overlay` and `--app-preview-blur`. Anchor popovers to their shared controls. Settings uses an opaque dialog with a blurred backdrop behind it.

## Components and reference states

| Pattern | Figma reference | Frontend |
| --- | --- | --- |
| Workspace header and tool menus | [Menu masters](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=155-400) · [Interactive variants](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=180-504) | [AppHeader](app/src/components/app-header.tsx) · [Tool registry](app/src/lib/workspace-tools.ts) · [Shell styles](app/src/workspace-shell.css) |
| Sidebar, file name, and actions | [Pinned file name](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=718-34808) | [WorkspaceInspector](app/src/components/workspace-inspector.tsx) · [Export filename rules](design/README.md#export-filenames) |
| Video playback and advanced settings | [Video playback settings](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=603-30358) · [Shared popover](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=544-4872) | [Video player shell](app/src/components/previews/video-player-shell.tsx) · [Shared controls](app/src/components/app-controls.tsx) |
| Image comparison and Skin Enhance | [Upscale review and zoom](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=376-44856) · [Skin Enhance journey](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=292-43) | [Image comparison](app/src/components/previews/image-compare-preview.tsx) · [Skin mask editor](app/src/components/previews/skin-mask-editor.tsx) |
| Settings | [Settings states](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=245-20636) · [Shared Settings controls](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=245-20641) | [Settings dialog](app/src/components/settings/settings-dialog.tsx) · [Catalog rows](app/src/components/settings/catalog-tool-row.tsx) · [Fonts](app/src/components/settings/subtitle-font-settings.tsx) |

### Workspace menus

The header menus are the entry points for all tools. Preserve the shared popover below the tabs with the triggers visible. Keep navigation glyphs stable through hover and selection. Inside the menu, put icons on group headings and use shared text rows for individual tools. Preserve hover, keyboard focus, active selection, and dismissal. Add entries through the tool registry and the matching Figma menu variant. Keep the loaded source and selection when the destination tool supports them.

**Audio example.** The [approved Audio menu](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=155-487) and [its tool-entry frame](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=156-9713) define the reusable pattern. The approved [generative Audio menu](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=775-36375) adds Generate voice and Sound effects as shared menu rows while preserving the existing Audio groups and states. A change to the menu layout itself belongs in the shared variants and needs design review.

### Generative audio

The approved [voice](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=771-35750), [clone](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=771-35961) and [sound-effects](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=771-36353) screens reuse `GenerativePromptBox`, `WorkspaceInspector`, the shared popovers, and `AudioPreview`. Keep reference playback below the composer and use the person icon for instructions and reference transcripts. The [voice-choice popover](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=800-37695) contains real sample playback and waveforms. Install, repair and uninstall belong in the unified Settings → Tool catalog → Audio list. See [the integration guide](docs/AUDIO_GENERATION.md) for runtime capabilities and project behavior.

### Workspace controls

Keep the output file name pinned above the sidebar actions with a separate read-only extension. Keep the primary action on the right, with consistent footer padding. Use the shared [field help](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=573-4873) and respect **Show info icons** in Settings. Keep the Video playback gear inside the bar and center its popover on the bar. Audio Convert uses the floating transport variant. Other Audio tools use the docked transport. Skin Enhance opens from a standalone photo and from a VOSR result, using the same mask editor and comparison controls.

### Settings

- [Tool catalog](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=245-20638) is an overview. Keep tool name, purpose, and installation status visible. Use **Manage** for setup and maintenance. Show basic facts in the detail view. Give paths the full content width with small icons. Keep actions in one row with the primary action on the right.
- [Runtimes](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=453-46108) keeps environments and GPU libraries in distinct tabs. Setup installs the selected model and its missing dependencies on demand. Model downloads and installed runtimes use [shared tool storage](docs/WORKSPACE.md#shared-linux-tool-installations).
- [Fonts](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=453-46107) uses **Installed** and **Explore** tabs. One Install makes the font available to all apps. Offer **Remove** under Installed and **Retry** in Explore when installation fails. Put the font category next to its name and Refresh catalogue next to search.
- [About](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=310-6090) includes third-party credits.
- [Folders](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=453-46105) covers output and temporary folders in Figma. [Preview cache](app/src/components/settings/preview-cache-settings.tsx) is present in the app and still needs matching Figma states for the path, size, clear confirmation, and failure. It stores reusable timeline thumbnails. Temp holds job scratch and Output holds saved exports.

## Visual review

For each UI change, record the exact Figma frame links, the shared components reused, and any approved differences. Include side-by-side captures from the candidate in Linux staging at **1600 × 1000** and **1280 × 800**. Capture the states affected by the change, such as open, hover, active, empty, loaded, blocked, or recovery. Exercise keyboard focus and the route into and out of the changed state. For changes to shared navigation, check Video, Image, and Audio with the menus open. Record any state still unverified in the PR.

### Audio library and reusable voices

The user requested the current audio corrections in both Figma and the app. [Voice dropdown and groups](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=800-37695), [advanced sliders](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=800-37650), [save voice dialog](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=904-40683), and [sound-effects library](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=771-36353) reuse the current shell, WAN/FLUX composer, shared range fields, popovers, metadata rows and voice preview controls.

Remove generative audio comparison. Keep model setup in Settings → Tool catalog → Audio. Place saved Cloned and Created voices in groups above presets; selecting one uses its owned audio and transcript for cloning. Show generated results in the right sidebar, filtered by tool, with prompt, duration and date. Use shared sliders with 0.05 steps and Reset-to-default behavior for Qwen advanced settings.

Contextual help opens only on icon hover and layers above popovers. Keep help icons inside popover headings, not inside the trigger button. Unplayed audio has lower opacity. Playback options and Play selection only belong exclusively in the bottom-right gear; omit fullscreen controls. Retain the shared MediaSourceBar return action. Validate at 1600 × 1000 and 1280 × 800.

The revised [library row](https://www.figma.com/design/oWxG33CIZ4hQsNfMmrImUt/app?node-id=898-5386) places filename, duration and `YY/MM/DD` date on one line; sound-effect projects have one row with a variation-count chip. Review variations as stacked waveforms using shared stem switches. Save Project copies only enabled variations; automatic original exports remain intact. Display Qwen defaults numerically: temperature 0.90, top-p 1.00, repetition penalty 1.05. Reset leaves requests on model defaults. Use the existing icon-and-slider duration pattern. Keep one Hugging Face credential editor below Show info icons in Preferences, shared by diarization and gated sound effects. Close workspace popovers before entering model setup.

Duration uses the Lucide Timer glyph. Playback speed uses shared range controls everywhere: 0.5–2× for audio and 0.25–1× for RIFE video review, in 0.05 steps. Preferences keeps one Hugging Face password field and Save/Remove actions; the field’s hover-only info explains that a read-only token is required. Qwen uses the same expandable CatalogFamily and individual CatalogRow structure as RIFE, with a five-variant installed count and per-variant status, setup/repair and removal confirmation. No Settings model-variant selector.
