# Documentation MOC

Project links: [[expectation]], [[plan]], [[progress_log]]

## Architecture

- [[documentation/architecture]] — plugin layers, module boundaries, data flow, and implementation constraints.
- [[documentation/phase-1-mvp]] — implemented MVP modules, validation rules, media resolution, and tests.
- [[documentation/phase-2-captions]] — caption settings, deterministic caption paths, caption panel layout, and Phase 2 test coverage.
- [[documentation/phase-3-top-navigation]] — preview thumbnails, adaptive plain navigation, the `counter` mode, tooltip lifetime, and rotated crop behavior.
- [[documentation/phase-4-video]] — video media resolution, custom playback controls, and caption frontmatter playback state.
- [[documentation/widget-size-controls]] — direct resize handles for `view_height` and `caption_size`, source updates, and tooltip policy.
- [[documentation/caption-placement]] — `caption: bottom | top | left | right | false`, `caption_size` as panel thickness, side layout grid, narrow-widget fallback, and resize directions.
- [[documentation/crop-controls]] — manual `view: crop` pan/zoom controls, caption frontmatter state, and keyboard routing.
- [[documentation/overlay-controls-layout]] — responsive video/crop overlay controls layout for normal, popup, ultra-compact, and hidden modes.
- [[documentation/caption-rendering-case-study]] — article-ready note about caption Markdown rendering pitfalls, whitespace modes, and the final compact preview solution.
- [[documentation/keyboard-navigation-backlog]] — implemented keyboard arrow navigation scope, fullscreen behavior, cleanup, and tests.
- [[documentation/remote-media-sources]] — backlog architecture for direct remote image/video URLs and YouTube embeds.
- [[documentation/stylesheet-specificity]] — how the stylesheet outranks Obsidian and community themes without `!important`, the `--og-cursor` variable, media kept out of theme image dimming, and the cascade harness.
- [[documentation/popout-windows]] — `el.doc`, `targetNode`, `instanceOf`, and per-document listeners that keep galleries working in Obsidian popout windows.
- [[documentation/gallery-fullscreen]] — fullscreen through the document element and the top layer, so page previews from caption links stay visible and usable.
- [[documentation/gallery-position]] — each gallery reopens on the slide it was left on; stored per device, the `Remember the open slide` setting.
- [[documentation/release-pipeline]] — tag-driven GitHub Actions release, artifact attestations, version bump checklist, and asset verification.

## Planning

- [[plan]] — canonical development plan and phase breakdown.

## Logs

- [[progress_log]] — current project status and chronological session log.
