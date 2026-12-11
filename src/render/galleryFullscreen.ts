// Documentation: [[documentation/gallery-fullscreen]]

/** Root class while the gallery fills the screen. */
export const GALLERY_FULLSCREEN_CLASS = "is-fullscreen";

/** Marks a hover popover moved into the top layer above the fullscreen gallery. */
export const TOP_LAYER_POPOVER_CLASS = "og-gallery__top-layer-popover";

const HOVER_POPOVER_SELECTOR = ".popover.hover-popover";

export interface GalleryFullscreen {
  /** Leaves fullscreen and puts the gallery back into the note; later calls do nothing. */
  exit(): void;
}

/**
 * Shows the gallery over the whole screen and keeps page previews usable.
 *
 * Fullscreen on the gallery itself is not enough: Chromium makes everything
 * outside the fullscreen element inert, like the page behind a modal dialog,
 * and Obsidian appends page previews to `body`. A preview opened from a
 * caption link would never take a scroll, click, or keystroke. So the
 * document element goes fullscreen, which leaves nothing inert, and the
 * gallery is a manual popover in the top layer above it. Hover popovers that
 * appear later go into the top layer above the gallery.
 *
 * `onExit` runs once, when fullscreen ends by `exit()`, Esc, or the OS.
 * Without the Popover API the gallery element goes fullscreen as before, and
 * previews stay behind it.
 */
export async function enterGalleryFullscreen(rootEl: HTMLElement, onExit: () => void): Promise<GalleryFullscreen> {
  const doc = rootEl.doc;
  const inTopLayer = typeof rootEl.showPopover === "function";
  const fullscreenEl = inTopLayer ? doc.documentElement : rootEl;
  await fullscreenEl.requestFullscreen();

  rootEl.classList.add(GALLERY_FULLSCREEN_CLASS);
  let stopPopovers = (): void => undefined;
  if (inTopLayer) {
    rootEl.popover = "manual";
    rootEl.showPopover();
    stopPopovers = keepHoverPopoversAbove(doc);
  }

  let active = true;
  const restore = (): void => {
    if (!active) {
      return;
    }

    active = false;
    doc.removeEventListener("fullscreenchange", onFullscreenChange);
    stopPopovers();
    if (inTopLayer) {
      if (rootEl.matches(":popover-open")) {
        rootEl.hidePopover();
      }

      rootEl.removeAttribute("popover");
    }

    rootEl.classList.remove(GALLERY_FULLSCREEN_CLASS);
    onExit();
  };
  const onFullscreenChange = (): void => {
    if (doc.fullscreenElement !== fullscreenEl) {
      restore();
    }
  };
  doc.addEventListener("fullscreenchange", onFullscreenChange);

  return {
    exit: () => {
      restore();
      if (doc.fullscreenElement === fullscreenEl) {
        void doc.exitFullscreen().catch(() => undefined);
      }
    },
  };
}

/**
 * Puts every hover popover that appears in `body` into the top layer, above
 * the gallery; a later popover lands above an earlier one, so a nested preview
 * covers its parent. The returned function stops watching and puts the
 * popovers still open back into the normal flow.
 */
function keepHoverPopoversAbove(doc: Document): () => void {
  const body = doc.body;
  const promote = (node: Node): void => {
    if (!node.instanceOf(HTMLElement) || !node.matches(HOVER_POPOVER_SELECTOR) || node.matches(":popover-open")) {
      return;
    }

    node.classList.add(TOP_LAYER_POPOVER_CLASS);
    node.popover = "manual";
    node.showPopover();
  };

  body.childNodes.forEach(promote);
  // A popout window has its own globals; observe its body with its own observer.
  const win = doc.win as Window & typeof globalThis;
  const observer = new win.MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach(promote);
    }
  });
  observer.observe(body, { childList: true });

  return () => {
    observer.disconnect();
    body.querySelectorAll<HTMLElement>(`.${TOP_LAYER_POPOVER_CLASS}`).forEach((popoverEl) => {
      if (popoverEl.matches(":popover-open")) {
        popoverEl.hidePopover();
      }

      popoverEl.removeAttribute("popover");
      popoverEl.classList.remove(TOP_LAYER_POPOVER_CLASS);
    });
  };
}
