# Videomaxxing

Follow the [workspace workflow](docs/WORKSPACE.md) for task branches, worktrees, validation, staging, and retirement. The [architecture guide](docs/ARCHITECTURE.md) describes application responsibilities and source locations.

Use the [shared Linux runtime store](docs/WORKSPACE.md#shared-linux-tool-installations) for new Linux tool installers. Resolve the same versioned installation for setup, status, and execution, and keep staging installs and user data isolated.

Use the [Graphify workflow](docs/GRAPHIFY_WORKFLOW.md) to check graph freshness and navigate relationships in the current checkout. Verify results against source and tests before making changes.

## UI and design changes

Use the [design registry](design/registry.md) to find the exact Figma journey, states, approval status, and React entry point for the tool or control. Update the Figma index and registry together when a screen is added, replaced, or approved.

Read [DESIGN.md](DESIGN.md) before changing any UI in Figma or code. Start with the exact approved Figma frames and shared components linked there. Extend those components and the existing app controls, including when a new tool needs a menu entry. Treat feature-local explorations as proposals for any shared pattern they change.

Use Graphify and source to confirm behavior. When a feature needs a layout or interaction that has no approved design, bring that state into Figma review before implementing it. For UI PRs, use the [visual review checklist](DESIGN.md#visual-review) and link the exact frames and Linux staging evidence.
