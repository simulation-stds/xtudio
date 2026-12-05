# Design references

Start with the [Xtudio design guide](../DESIGN.md) for approved Figma references, shared components, and visual review. The [Settings tool map](settings-tool-map.md) records the earlier design exploration. Use the current Figma states linked from the guide for implementation.

Local captures are kept under `screenshots/` and are ignored by Git. Captures may contain project media, workstation paths, settings, or run logs. Use synthetic or approved media and review any capture before adding it to a PR. The reviewed vector identity export is under `Identity/`.

## Export filenames

Across Figma and the frontend, filename controls edit only the name. Show the extension in a separate, non-editable suffix segment, derived from the tool or export format options. Keep the suffix visible during editing; changing a format updates the suffix without changing the name. Show both suffixes when an action offers multiple output formats. Saved results display their actual filename and format as read-only.

Use the shared `WorkspaceInspector` control in code and `Inspector / Output filename` in Figma. Bind Figma labels, name values, and format suffixes to the `Xtudio / Export filenames` text variables. Never include a mutable extension in a name text field. Export requests must attach the selected extension and preserve spaces, Unicode, and dots within the name.
