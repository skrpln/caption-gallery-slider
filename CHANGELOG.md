# Changelog

All notable changes to Caption Gallery Slider are documented in this file.

## 0.3.0

Slide counter, remembered slides, and page previews in fullscreen.

- `navigation: counter` shows the current slide and the slide count, such as `11/18`, above the media.
- Each gallery reopens on the slide it was left on. The position is kept per `gallery_id` on this device and follows the media file when files are added or re-sorted. Turn it off with `Remember the open slide` in the plugin settings.
- Page previews from caption links work in fullscreen: they appear over the gallery and can be scrolled, clicked, and edited. The document goes fullscreen and the gallery is shown in the top layer, because a fullscreen gallery made everything outside it inert.
- Hover previews of caption links follow the Page preview setting for reading view instead of always requiring Cmd/Ctrl.
- Links pasted into a caption keep their Markdown: the caption editor accepts plain text only.
- Themes that dim images, such as Minimal, no longer dim the gallery media on hover.
- The preview strip scrolls to the current thumbnail without scrolling the note.
- Development dependencies are updated, and `npm audit` reports no vulnerabilities. `moment`, which the `obsidian` typings pin, is raised to 2.31.0 through `overrides`. The typings stay at 1.13.1: see the popout window notes.

## 0.2.0

Caption placement and popout window support.

- `caption: bottom | top | left | right | false` places the caption panel on any side of the media; `caption: true` still means `bottom`. A side caption keeps portrait images at full height with the text beside them.
- `caption_size` sets the caption thickness: height for top and bottom captions, width for side captions. The caption resize handle follows the placement, and the first resize renames an older `caption_height` line to `caption_size`.
- A side caption moves below the media when the gallery is narrower than 440 px. In a hover preview it stays on its side and shares the width with the media half and half.
- W/A/S/D move a zoomed media by the same screen distance horizontally and vertically: 5% of the longer pannable distance per press. Before, a wide viewport moved faster sideways.
- Galleries in Obsidian popout windows keep their layout up to date: the size observer, animation frames, and timers come from the gallery's own window, so a side caption no longer stays at the bottom after the popout opens.
- Galleries in Obsidian popout windows react to arrow and WASD keys, leave the active state on a click elsewhere in that window, toggle fullscreen, and put the caret at the end of the caption when editing starts. The plugin reaches the document of the gallery's own window and checks event targets with Obsidian's cross-window `instanceOf`.
- The release workflow runs on Node 24 with `actions/checkout@v7`, `actions/setup-node@v7`, and `actions/attest-build-provenance@v4`.

## 0.1.4

Maintenance release answering the community scorecard for 0.1.3. Gallery syntax and behavior are unchanged.

- The stylesheet no longer uses `!important`. Rules that had to outrank a theme now do so through selector specificity, and the cursor shown during a resize drag comes from a single `--og-cursor` variable.
- The buttons over the media fade in and out with the overlay that holds them, so hovering one now brightens it as the other gallery buttons do.
- The build marks Node builtins external through `node:module` instead of the `builtin-modules` package, which is no longer a dependency.
- Tagging a version builds, tests, and signs `main.js`, `manifest.json`, and `styles.css` on GitHub Actions, so the release assets carry artifact attestations.

## 0.1.3

Obsidian DOM helpers, declarative settings, and slide display fixes.

- The gallery DOM is built with Obsidian's `createEl`, `createDiv`, and `createSpan` helpers instead of `document.createElement`.
- The settings tab declares its setting through `getSettingDefinitions()`, so the caption folder appears in the settings search of Obsidian 1.13 and newer. Older versions keep the imperative tab.
- Showing a slide applies its stored rotation and crop without the transition, so the media no longer zooms or spins into place after the caption note loads.
- Cmd/Ctrl-click on the caption note button opens the note in a new tab; the split and new-window modifiers work like on links.

## 0.1.2

Rotation and caption storage fixes.

- Media with a panned crop now rotates around the viewport center; zoom still scales around the crop focus.
- The rotate transition always turns clockwise, including the step from 270 back to 0.
- Drag and WASD crop panning follow the screen after a quarter turn.
- Caption note paths are resolved case-insensitively against existing vault folders, so a gallery id that changed case keeps its caption notes and rotation no longer fails silently.
- Failed caption writes show a notice and roll the change back instead of leaving the gallery out of sync.

## 0.1.1

Maintenance release ahead of the Community Plugins submission. Gallery syntax and behavior are unchanged.

- Fixed every error reported by the official Obsidian ESLint rules.
- Dynamic styles are applied with `setCssProps` and `setCssStyles` instead of direct `style` writes.
- Timers use the window API for popout window compatibility.
- Gallery renderer callbacks are typed as function properties, and stored settings are typed instead of `any`.
- The "Video position" and "Insert caption" labels use sentence case.

## 0.1.0

Initial public release.

- Added `gallery` code block rendering for local image and video media.
- Added recursive folder scanning, explicit file lists, deduplication, and sorting.
- Added plain and preview navigation modes.
- Added editable Markdown captions stored as ordinary vault notes.
- Added internal link click and hover preview support inside rendered captions.
- Added custom video controls, playback state, fragment ranges, and looped fragments.
- Added fullscreen, crop/fit view modes, rotation, manual crop pan/zoom, and resize handles.
- Added responsive overlay controls for narrow popups and small viewports.
- Caption text follows the active theme and the reading mode of the note, so a
  caption reads like a line of the note it lives in.
- Requires Obsidian 1.6.6 or newer. Desktop only in this release.
