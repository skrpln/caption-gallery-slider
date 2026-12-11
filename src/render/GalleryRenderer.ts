// Documentation: [[documentation/architecture]], [[documentation/phase-4-video]], [[documentation/widget-size-controls]], [[documentation/keyboard-navigation-backlog]], [[documentation/crop-controls]], [[documentation/overlay-controls-layout]], [[documentation/stylesheet-specificity]], [[documentation/caption-placement]], [[documentation/popout-windows]]

import { Keymap, MarkdownRenderChild, setIcon, setTooltip, type PaneType } from "obsidian";
import type { GalleryCaptionPlacement, GalleryConfig } from "../parser/galleryBlockParser";
import type { GallerySizeOption } from "../parser/galleryBlockEditor";
import type { GalleryItem } from "../media/mediaTypes";
import { clockwiseRotationAngle, counterclockwiseRotationAngle, normalizeRotation } from "../media/mediaRotation";
import { createGalleryState, goToIndex, nextIndex, previousIndex, type GalleryState } from "../state/galleryState";
import type { CaptionState } from "../captions/obsidianCaptionService";
import { DEFAULT_VIDEO_PLAYBACK, type CaptionVideoPlayback } from "../captions/captionMarkdown";
import { toggleCaptionTask } from "../captions/captionTasks";
import {
  CROP_ZOOM_STEP,
  DEFAULT_CROP,
  panCropByKeyboard,
  panCropByPixels,
  scaleCropZoom,
  zoomCrop,
  type CaptionCrop,
  type CropSize,
} from "../captions/captionCrop";
import { enterGalleryFullscreen, type GalleryFullscreen } from "./galleryFullscreen";
import {
  chooseTopNavigationLayout,
  formatNavigationCounter,
  nearestStripScroll,
  navigationPointerToIndex,
  type TopNavigationLayout,
} from "./navigationLayout";
import {
  AUTO_HIDING_TOOLTIP_CLASS,
  registerAutoHidingTooltip,
  setTooltipLabel,
} from "./autoHidingTooltip";
import type { GalleryCropKeyboardDirection, GalleryCropZoomDirection, GalleryKeyboardTarget } from "./keyboardNavigation";
import { chooseOverlayControlsLayout, type OverlayControlsLayout } from "./overlayControlsLayout";
import { isSideCaption, resizeHandleDelta, resolveCaptionLayout, type CaptionLayout } from "./captionPlacement";
import {
  clampVideoRangeEdge,
  formatVideoProgressTime,
  normalizeVideoTimeRange,
  videoProgressPointerTime,
  videoTimeToProgress,
  type VideoTimeRange,
} from "./videoProgressTime";

export interface GalleryRendererOptions {
  config: GalleryConfig;
  items: GalleryItem[];
  getResourcePath: (path: string) => string | null;
  getCaption?: (item: GalleryItem) => Promise<CaptionState>;
  saveCaption?: (item: GalleryItem, body: string) => Promise<CaptionState>;
  rotateCaption?: (item: GalleryItem, rotation: number) => Promise<CaptionState>;
  saveCrop?: (item: GalleryItem, crop: CaptionCrop) => Promise<CaptionState>;
  saveVideoPlayback?: (item: GalleryItem, playback: CaptionVideoPlayback) => Promise<CaptionState>;
  /** Opens the caption note; `newLeaf` follows the modifier keys of the click. */
  openCaption?: (item: GalleryItem, newLeaf: PaneType | boolean) => Promise<void>;
  saveSizeOption?: (option: GallerySizeOption, value: number) => Promise<void>;
  renderCaptionMarkdown?: (
    markdown: string,
    containerEl: HTMLElement,
    sourcePath: string,
    component: MarkdownRenderChild,
  ) => Promise<void>;
  activateKeyboardTarget?: (target: GalleryKeyboardTarget) => void;
  /** Index of the item to open on; kept inside the media set. */
  initialIndex?: number;
  /** Called with every item the gallery shows, the first one included. */
  onItemShown?: (item: GalleryItem, index: number) => void;
  /** Tells the user that a caption note could not be read or written. */
  reportError?: (message: string, error: unknown) => void;
}

interface GalleryResizeState {
  option: GallerySizeOption;
  /** Caption placement rendered when the drag started; it decides the drag direction. */
  placement: GalleryCaptionPlacement;
  pointerId: number;
  handleEl: HTMLElement;
  startX: number;
  startY: number;
  startSize: number;
}

interface CropDragState {
  pointerId: number;
  lastX: number;
  lastY: number;
  activated: boolean;
  timer: number | null;
}

type VideoRangeEdge = "start" | "end";

const MIN_VIEW_HEIGHT = 120;
const MAX_GALLERY_SIZE = 1400;
const CAPTION_PLACEMENTS: readonly GalleryCaptionPlacement[] = ["bottom", "top", "left", "right"];
const CROP_LONG_PRESS_MS = 1000;
const CROP_WHEEL_ZOOM_DIVISOR = 500;
const CROP_INTERACTION_CURSOR_MS = 320;
let videoProgressLabelId = 0;

export class GalleryRenderer extends MarkdownRenderChild implements GalleryKeyboardTarget {
  private readonly config: GalleryConfig;
  private readonly items: GalleryItem[];
  private readonly getResourcePath: (path: string) => string | null;
  private readonly getCaption: ((item: GalleryItem) => Promise<CaptionState>) | null;
  private readonly saveCaption: ((item: GalleryItem, body: string) => Promise<CaptionState>) | null;
  private readonly rotateCaption: ((item: GalleryItem, rotation: number) => Promise<CaptionState>) | null;
  private readonly saveCrop: ((item: GalleryItem, crop: CaptionCrop) => Promise<CaptionState>) | null;
  private readonly saveVideoPlayback: ((item: GalleryItem, playback: CaptionVideoPlayback) => Promise<CaptionState>) | null;
  private readonly openCaption: ((item: GalleryItem, newLeaf: PaneType | boolean) => Promise<void>) | null;
  private readonly saveSizeOption: ((option: GallerySizeOption, value: number) => Promise<void>) | null;
  private readonly renderCaptionMarkdown: GalleryRendererOptions["renderCaptionMarkdown"] | null;
  private readonly activateKeyboardTarget: ((target: GalleryKeyboardTarget) => void) | null;
  private readonly reportError: ((message: string, error: unknown) => void) | null;
  private readonly onItemShown: ((item: GalleryItem, index: number) => void) | null;
  private state: GalleryState;
  private rootEl: HTMLElement | null = null;
  private viewportEl: HTMLElement | null = null;
  private captionEl: HTMLElement | null = null;
  private captionContentEl: HTMLElement | null = null;
  private captionProbeEl: HTMLElement | null = null;
  private captionOpenButtonEl: HTMLButtonElement | null = null;
  private captionResizeHandleEl: HTMLElement | null = null;
  private captionLayout: CaptionLayout | null = null;
  private captionState: CaptionState | null = null;
  private fullscreenButtonEl: HTMLButtonElement | null = null;
  private fullscreen: GalleryFullscreen | null = null;
  private overlayControlsEl: HTMLElement | null = null;
  private mediaActionsEl: HTMLElement | null = null;
  private rotateButtonEl: HTMLButtonElement | null = null;
  private zoomInButtonEl: HTMLButtonElement | null = null;
  private zoomOutButtonEl: HTMLButtonElement | null = null;
  private mediaEl: HTMLImageElement | HTMLVideoElement | null = null;
  private videoControlsEl: HTMLElement | null = null;
  private videoPlayButtonEl: HTMLButtonElement | null = null;
  private videoMuteButtonEl: HTMLButtonElement | null = null;
  private videoLoopButtonEl: HTMLButtonElement | null = null;
  private videoProgressEl: HTMLElement | null = null;
  private videoProgressRangeEl: HTMLElement | null = null;
  private videoProgressStartHandleEl: HTMLElement | null = null;
  private videoProgressEndHandleEl: HTMLElement | null = null;
  private videoProgressTooltipEl: HTMLElement | null = null;
  private navEl: HTMLElement | null = null;
  private navRailEl: HTMLElement | null = null;
  private navThumbEl: HTMLElement | null = null;
  private navCounterEl: HTMLElement | null = null;
  private dotEls: HTMLButtonElement[] = [];
  private previewStripEl: HTMLElement | null = null;
  private previewButtonEls: HTMLButtonElement[] = [];
  private navigationLayout: TopNavigationLayout = "dots";
  /** Size observer created by the window that holds the gallery; see observeWidgetSize(). */
  private sizeObserver: ResizeObserver | null = null;
  /** Documents that already report pointer presses outside this gallery. */
  private readonly outsidePointerDocuments = new WeakSet<Document>();
  private overlayControlsLayout: OverlayControlsLayout = "normal";
  private draggingNavigation = false;
  private draggingVideoProgress = false;
  private draggingVideoRangeEdge: VideoRangeEdge | null = null;
  private pointerStartX: number | null = null;
  private lastWheelNavigationAt = 0;
  private currentRotation = 0;
  private currentCrop: CaptionCrop = DEFAULT_CROP;
  private currentPlayback: CaptionVideoPlayback = DEFAULT_VIDEO_PLAYBACK;
  private inputActive = false;
  private pointerInside = false;
  private captionEditing = false;
  private captionRenderToken = 0;
  private captionSaveToken = 0;
  private captionLoading: Promise<void> | null = null;
  private rotationSaveToken = 0;
  private resizeState: GalleryResizeState | null = null;
  private cropDragState: CropDragState | null = null;
  private cropPersistTimer: number | null = null;
  private cropZoomCursorTimer: number | null = null;
  private suppressViewportClick = false;

  constructor(containerEl: HTMLElement, options: GalleryRendererOptions) {
    super(containerEl);
    this.config = options.config;
    this.items = options.items;
    this.getResourcePath = options.getResourcePath;
    this.getCaption = options.getCaption ?? null;
    this.saveCaption = options.saveCaption ?? null;
    this.rotateCaption = options.rotateCaption ?? null;
    this.saveCrop = options.saveCrop ?? null;
    this.saveVideoPlayback = options.saveVideoPlayback ?? null;
    this.openCaption = options.openCaption ?? null;
    this.saveSizeOption = options.saveSizeOption ?? null;
    this.renderCaptionMarkdown = options.renderCaptionMarkdown ?? null;
    this.activateKeyboardTarget = options.activateKeyboardTarget ?? null;
    this.reportError = options.reportError ?? null;
    this.onItemShown = options.onItemShown ?? null;
    this.state = createGalleryState(options.items.length, options.initialIndex);
  }

  onload(): void {
    this.render();
    this.register(() => {
      this.clearCropDragTimer();
      this.clearCropPersistTimer();
      this.clearCropZoomCursorTimer();
      this.sizeObserver?.disconnect();
      this.sizeObserver = null;
    });
  }

  /** Window that holds the gallery: the main window or an Obsidian popout. */
  private get win(): Window {
    return this.containerEl.win;
  }

  private render(): void {
    this.containerEl.empty();

    const root = createDiv({ cls: `og-gallery og-gallery--view-${this.config.view}` });
    root.setCssProps({ "--og-view-height": `${this.config.viewHeight}px` });
    this.rootEl = root;
    this.containerEl.appendChild(root);
    this.registerRootActivation(root);

    if (this.items.length === 0) {
      root.appendChild(createMessage("No supported media files found."));
      return;
    }

    const navEl = this.createNavigation();
    const viewportEl = this.createViewport();
    const controlsEl = this.createControls();
    const captionEl = this.config.caption ? this.createCaption() : null;

    viewportEl.appendChild(navEl);
    root.append(viewportEl, controlsEl);
    if (captionEl) {
      root.appendChild(captionEl);
    }
    this.observeWidgetSize();
    this.register(root.onWindowMigrated(() => this.observeWidgetSize()));
    this.register(() => this.fullscreen?.exit());
    this.updateView();
  }

  private registerRootActivation(root: HTMLElement): void {
    this.registerDomEvent(root, "focusin", () => {
      this.setInputActive(true);
      this.watchOutsidePointer(root);
      this.activateKeyboardTarget?.(this);
    });

    this.registerDomEvent(root, "pointerenter", () => {
      this.pointerInside = true;
      this.watchOutsidePointer(root);
      this.activateKeyboardTarget?.(this);
    });

    this.registerDomEvent(root, "pointerover", () => {
      this.pointerInside = true;
      this.activateKeyboardTarget?.(this);
    });

    this.registerDomEvent(root, "pointerleave", () => {
      this.pointerInside = false;
    });

    this.registerDomEvent(root, "pointerdown", () => {
      this.setInputActive(true);
      this.watchOutsidePointer(root);
      this.activateKeyboardTarget?.(this);
    });
  }

  /**
   * Deactivates the gallery on a press anywhere else in its window. The
   * listener goes to the document the gallery is in when it is first used:
   * a gallery rendered for a popout window may still belong to the main
   * document while it is being built.
   */
  private watchOutsidePointer(root: HTMLElement): void {
    const doc = root.doc;
    if (this.outsidePointerDocuments.has(doc)) {
      return;
    }

    this.outsidePointerDocuments.add(doc);
    this.registerDomEvent(doc, "pointerdown", (event: PointerEvent) => {
      const target = event.targetNode;
      if (!target) {
        return;
      }

      const inside = root.contains(target);
      this.pointerInside = inside;
      this.setInputActive(inside);
    });
  }

  canHandleKeyboard(): boolean {
    return Boolean(this.rootEl?.isConnected)
      && this.items.length > 0
      && !this.captionEditing
      && (this.inputActive || this.pointerInside || this.isRootFullscreen());
  }

  nextFromKeyboard(): void {
    this.next();
  }

  previousFromKeyboard(): void {
    this.previous();
  }

  panCropFromKeyboard(direction: GalleryCropKeyboardDirection): boolean {
    if (!this.canAdjustCrop() || !this.viewportEl) {
      return false;
    }

    this.applyCrop(panCropByKeyboard(
      this.currentCrop,
      cropKeyboardDirection(direction),
      { width: this.viewportEl.clientWidth, height: this.viewportEl.clientHeight },
      this.getMediaSize(),
      this.currentRotation,
    ));
    this.queuePersistCrop();
    return true;
  }

  /** Intrinsic size of the current media, or zero while it is not loaded. */
  private getMediaSize(): CropSize {
    if (this.mediaEl?.instanceOf(HTMLVideoElement)) {
      return { width: this.mediaEl.videoWidth, height: this.mediaEl.videoHeight };
    }

    if (this.mediaEl?.instanceOf(HTMLImageElement)) {
      return { width: this.mediaEl.naturalWidth, height: this.mediaEl.naturalHeight };
    }

    return { width: 0, height: 0 };
  }

  zoomCropFromKeyboard(direction: GalleryCropZoomDirection): boolean {
    if (!this.canAdjustCrop()) {
      return false;
    }

    this.adjustCropZoom(direction === "in" ? CROP_ZOOM_STEP : -CROP_ZOOM_STEP, true);
    return true;
  }

  private isRootFullscreen(): boolean {
    if (!this.rootEl) {
      return false;
    }

    // A video of the gallery can also be fullscreen on its own.
    const fullscreenElement = this.rootEl.doc.fullscreenElement;
    return this.fullscreen !== null || Boolean(fullscreenElement && this.rootEl.contains(fullscreenElement));
  }

  private createFullscreenButton(): HTMLButtonElement {
    const button = createEl("button", { cls: "og-gallery__fullscreen", attr: { type: "button" } });
    this.setButtonLabel(button, "fullscreen");
    button.textContent = "⛶";
    this.fullscreenButtonEl = button;
    this.registerDomEvent(button, "click", () => this.toggleFullscreen());
    return button;
  }

  private createRotateButton(): HTMLButtonElement {
    const button = createEl("button", { cls: "og-gallery__rotate", attr: { type: "button" } });
    this.setButtonLabel(button, "rotate");
    button.textContent = "↻";
    this.rotateButtonEl = button;
    this.registerDomEvent(button, "click", (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      void this.rotateCurrentMedia();
    });
    return button;
  }

  private createCropZoomButton(kind: "in" | "out"): HTMLButtonElement {
    const button = createEl("button", {
      cls: `og-gallery__crop-zoom og-gallery__crop-zoom--${kind}`,
      attr: { type: "button" },
    });
    this.setButtonLabel(button, kind === "in" ? "zoom in" : "zoom out");
    setIcon(button, kind === "in" ? "plus" : "minus");
    this.registerDomEvent(button, "click", (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      this.adjustCropZoom(kind === "in" ? CROP_ZOOM_STEP : -CROP_ZOOM_STEP, true);
    });
    if (kind === "in") {
      this.zoomInButtonEl = button;
    } else {
      this.zoomOutButtonEl = button;
    }
    return button;
  }

  private createMediaActions(): HTMLElement {
    const actionsEl = createDiv({ cls: "og-gallery__media-actions" });
    this.mediaActionsEl = actionsEl;
    actionsEl.append(
      this.createCropZoomButton("in"),
      this.createCropZoomButton("out"),
      this.createRotateButton(),
    );
    return actionsEl;
  }

  private createNavigation(): HTMLElement {
    const navEl = createDiv({ cls: "og-gallery__nav" });
    this.navEl = navEl;
    this.dotEls = [];
    this.previewButtonEls = [];
    this.navCounterEl = null;

    const previewEl = createDiv({ cls: "og-gallery__preview" });
    this.previewStripEl = previewEl;
    this.registerDomEvent(previewEl, "wheel", (event: WheelEvent) => {
      const primaryDelta = Math.abs(event.deltaX) >= Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (Math.abs(primaryDelta) < 1) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      previewEl.scrollLeft += primaryDelta;
    });

    this.items.forEach((item, index) => {
      const previewButtonEl = createEl("button", { cls: "og-gallery__preview-item", attr: { type: "button" } });
      this.registerDomEvent(previewButtonEl, "click", () => this.goTo(index));

      const resourcePath = this.getResourcePath(item.path);
      if (resourcePath) {
        if (item.kind === "video") {
          previewButtonEl.classList.add("is-video");
          const videoEl = createEl("video");
          videoEl.src = buildVideoPreviewSrc(resourcePath);
          videoEl.muted = true;
          videoEl.playsInline = true;
          videoEl.preload = "metadata";
          videoEl.setAttribute("aria-hidden", "true");
          const playIconEl = createSpan({ cls: "og-gallery__preview-play" });
          setIcon(playIconEl, "play");
          previewButtonEl.append(videoEl, playIconEl);
        } else {
          const imageEl = createEl("img");
          imageEl.src = resourcePath;
          imageEl.alt = "";
          imageEl.loading = "lazy";
          imageEl.decoding = "async";
          previewButtonEl.appendChild(imageEl);
        }
      } else {
        const placeholderEl = createSpan({ text: item.name.slice(0, 3) });
        previewButtonEl.appendChild(placeholderEl);
      }

      previewEl.appendChild(previewButtonEl);
      this.previewButtonEls.push(previewButtonEl);
    });

    this.items.forEach((_item, index) => {
      const dotEl = createEl("button", { cls: "og-gallery__dot", attr: { type: "button" } });
      this.registerDomEvent(dotEl, "click", () => this.goTo(index));
      navEl.appendChild(dotEl);
      this.dotEls.push(dotEl);
    });

    const railEl = createDiv({ cls: "og-gallery__nav-rail" });
    railEl.setAttribute("role", "slider");
    railEl.setAttribute("aria-valuemin", "1");
    railEl.setAttribute("aria-valuemax", String(this.items.length));
    railEl.tabIndex = 0;

    const thumbEl = createDiv({ cls: "og-gallery__nav-thumb" });
    railEl.appendChild(thumbEl);
    navEl.appendChild(railEl);
    this.navRailEl = railEl;
    this.navThumbEl = thumbEl;

    this.registerDomEvent(railEl, "pointerdown", (event: PointerEvent) => {
      event.preventDefault();
      this.draggingNavigation = true;
      railEl.setPointerCapture(event.pointerId);
      this.goToIndexFromNavigationPointer(event);
    });

    this.registerDomEvent(railEl, "pointermove", (event: PointerEvent) => {
      if (!this.draggingNavigation) {
        return;
      }

      event.preventDefault();
      this.goToIndexFromNavigationPointer(event);
    });

    this.registerDomEvent(railEl, "pointerup", (event: PointerEvent) => {
      this.draggingNavigation = false;
      if (railEl.hasPointerCapture(event.pointerId)) {
        railEl.releasePointerCapture(event.pointerId);
      }
    });

    this.registerDomEvent(railEl, "pointercancel", (event: PointerEvent) => {
      this.draggingNavigation = false;
      if (railEl.hasPointerCapture(event.pointerId)) {
        railEl.releasePointerCapture(event.pointerId);
      }
    });

    this.registerDomEvent(railEl, "keydown", (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        this.previous();
      }

      if (event.key === "ArrowRight") {
        event.preventDefault();
        this.next();
      }
    });

    if (this.config.navigation === "counter") {
      this.navCounterEl = navEl.createSpan({ cls: "og-gallery__nav-counter" });
    }

    this.updateNavigationLayout();
    navEl.prepend(previewEl);
    return navEl;
  }

  private createViewport(): HTMLElement {
    const viewportEl = createDiv({ cls: "og-gallery__viewport" });
    viewportEl.tabIndex = 0;
    this.viewportEl = viewportEl;

    const fullscreenButton = this.createFullscreenButton();
    const overlayControlsEl = this.createOverlayControls();
    const resizeHandleEl = this.createResizeHandle("view_height");

    this.registerDomEvent(viewportEl, "pointerdown", (event: PointerEvent) => {
      this.pointerInside = true;
      this.setInputActive(true);
      this.activateKeyboardTarget?.(this);
      this.pointerStartX = event.clientX;
      this.startCropPress(event);
    });

    this.registerDomEvent(viewportEl, "click", (event: MouseEvent) => {
      this.pointerInside = true;
      this.setInputActive(true);
      this.activateKeyboardTarget?.(this);
      if (this.suppressViewportClick) {
        this.suppressViewportClick = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (eventElement(event)?.closest("button, .og-gallery__overlay-controls, .og-gallery__nav")) {
        return;
      }

      const item = this.items[this.state.currentIndex];
      if (item?.kind === "video") {
        void this.toggleVideoPlayback();
      }
    });

    this.registerDomEvent(viewportEl, "pointermove", (event: PointerEvent) => {
      this.pointerInside = true;
      this.activateKeyboardTarget?.(this);
      this.updateCropPress(event);
    });

    this.registerDomEvent(viewportEl, "pointerover", () => {
      this.pointerInside = true;
      this.activateKeyboardTarget?.(this);
    });

    this.registerDomEvent(viewportEl, "pointerenter", () => {
      this.pointerInside = true;
      this.activateKeyboardTarget?.(this);
    });

    this.registerDomEvent(viewportEl, "wheel", (event: WheelEvent) => {
      if (eventElement(event)?.closest(".og-gallery__preview, .og-gallery__overlay-controls")) {
        return;
      }

      if (event.ctrlKey && this.canAdjustCrop()) {
        event.preventDefault();
        event.stopPropagation();
        this.applyCrop(scaleCropZoom(this.currentCrop, Math.exp(-event.deltaY / CROP_WHEEL_ZOOM_DIVISOR)));
        this.queuePersistCrop();
        this.markCropZoomInteraction();
        return;
      }

      if (!this.inputActive) {
        return;
      }

      const primaryDelta = Math.abs(event.deltaX) >= Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (Math.abs(primaryDelta) < 12) {
        return;
      }

      const now = Date.now();
      if (now - this.lastWheelNavigationAt < 220) {
        event.preventDefault();
        return;
      }

      event.preventDefault();
      this.lastWheelNavigationAt = now;
      if (primaryDelta > 0) {
        this.next();
      } else {
        this.previous();
      }
    });

    this.registerDomEvent(viewportEl, "pointerup", (event: PointerEvent) => {
      if (this.finishCropPress(event, true)) {
        this.pointerStartX = null;
        return;
      }

      if (this.pointerStartX === null) {
        return;
      }

      const delta = event.clientX - this.pointerStartX;
      this.pointerStartX = null;

      if (Math.abs(delta) < 40) {
        return;
      }

      if (delta < 0) {
        this.next();
      } else {
        this.previous();
      }
    });

    this.registerDomEvent(viewportEl, "pointercancel", (event: PointerEvent) => {
      this.finishCropPress(event, false);
      this.pointerStartX = null;
    });

    viewportEl.append(fullscreenButton, overlayControlsEl, resizeHandleEl);
    return viewportEl;
  }

  private createOverlayControls(): HTMLElement {
    const overlayEl = createDiv({ cls: "og-gallery__overlay-controls" });
    this.overlayControlsEl = overlayEl;

    this.registerDomEvent(overlayEl, "pointerdown", (event: PointerEvent) => {
      event.stopPropagation();
    });

    this.registerDomEvent(overlayEl, "click", (event: MouseEvent) => {
      event.stopPropagation();
    });

    overlayEl.append(
      this.createVideoControls(),
      this.createMediaActions(),
      this.createVideoProgress(),
    );
    return overlayEl;
  }

  private createVideoControls(): HTMLElement {
    const controlsEl = createDiv({ cls: "og-gallery__video-controls" });
    this.videoControlsEl = controlsEl;

    this.registerDomEvent(controlsEl, "pointerdown", (event: PointerEvent) => {
      event.stopPropagation();
    });

    this.registerDomEvent(controlsEl, "click", (event: MouseEvent) => {
      event.stopPropagation();
    });

    const playButtonEl = this.createVideoButton("play", "play");
    const muteButtonEl = this.createVideoButton("sound off", "volume-x");
    const loopButtonEl = this.createVideoButton("loop", "infinity");

    this.videoPlayButtonEl = playButtonEl;
    this.videoMuteButtonEl = muteButtonEl;
    this.videoLoopButtonEl = loopButtonEl;

    this.registerDomEvent(playButtonEl, "click", (event: MouseEvent) => {
      event.preventDefault();
      void this.toggleVideoPlayback();
    });

    this.registerDomEvent(muteButtonEl, "click", (event: MouseEvent) => {
      event.preventDefault();
      void this.toggleVideoMuted();
    });

    this.registerDomEvent(loopButtonEl, "click", (event: MouseEvent) => {
      event.preventDefault();
      void this.toggleVideoLoop();
    });

    controlsEl.append(playButtonEl, muteButtonEl, loopButtonEl);
    return controlsEl;
  }

  private createVideoProgress(): HTMLElement {
    const progressEl = createDiv({ cls: "og-gallery__video-progress" });
    progressEl.setAttribute("role", "slider");
    progressEl.setAttribute("aria-valuemin", "0");
    progressEl.setAttribute("aria-valuemax", "1000");
    progressEl.setAttribute("aria-valuenow", "0");
    progressEl.setAttribute("aria-valuetext", "00:00");
    progressEl.tabIndex = 0;
    const progressLabelEl = createSpan();
    videoProgressLabelId += 1;
    progressLabelEl.id = `og-gallery-video-progress-${videoProgressLabelId}`;
    progressLabelEl.className = "og-gallery__visually-hidden";
    progressLabelEl.textContent = "Video position";
    progressEl.setAttribute("aria-labelledby", progressLabelEl.id);
    const progressRangeEl = createDiv({ cls: "og-gallery__video-progress-range" });
    const progressStartHandleEl = createDiv({
      cls: "og-gallery__video-range-handle og-gallery__video-range-handle--start",
    });
    progressStartHandleEl.dataset.edge = "start";
    const progressEndHandleEl = createDiv({
      cls: "og-gallery__video-range-handle og-gallery__video-range-handle--end",
    });
    progressEndHandleEl.dataset.edge = "end";
    const progressThumbEl = createDiv({ cls: "og-gallery__video-progress-thumb" });
    progressEl.append(progressLabelEl, progressRangeEl, progressStartHandleEl, progressEndHandleEl, progressThumbEl);
    const progressTooltipEl = createDiv({ cls: "og-gallery__video-time-tooltip", text: "00:00" });
    this.rootEl?.appendChild(progressTooltipEl);

    this.videoProgressEl = progressEl;
    this.videoProgressRangeEl = progressRangeEl;
    this.videoProgressStartHandleEl = progressStartHandleEl;
    this.videoProgressEndHandleEl = progressEndHandleEl;
    this.videoProgressTooltipEl = progressTooltipEl;

    this.registerVideoRangeHandle(progressStartHandleEl, "start");
    this.registerVideoRangeHandle(progressEndHandleEl, "end");

    this.registerDomEvent(progressEl, "pointerdown", (event: PointerEvent) => {
      event.preventDefault();
      this.draggingVideoProgress = true;
      progressEl.setPointerCapture(event.pointerId);
      this.updateVideoProgressTooltip(event);
      this.seekVideoFromProgressPointer(event);
    });

    this.registerDomEvent(progressEl, "pointerenter", (event: PointerEvent) => {
      this.updateVideoProgressTooltip(event);
    });

    this.registerDomEvent(progressEl, "pointermove", (event: PointerEvent) => {
      this.updateVideoProgressTooltip(event);
      if (this.draggingVideoProgress) {
        event.preventDefault();
        this.seekVideoFromProgressPointer(event);
      }
    });

    this.registerDomEvent(progressEl, "pointerleave", () => {
      if (!this.draggingVideoProgress) {
        this.hideVideoProgressTooltip();
      }
    });

    this.registerDomEvent(progressEl, "pointerup", (event: PointerEvent) => {
      this.draggingVideoProgress = false;
      if (this.isPointerInsideVideoProgress(event)) {
        this.updateVideoProgressTooltip(event);
      } else {
        this.hideVideoProgressTooltip();
      }
      if (progressEl.hasPointerCapture(event.pointerId)) {
        progressEl.releasePointerCapture(event.pointerId);
      }
    });

    this.registerDomEvent(progressEl, "pointercancel", (event: PointerEvent) => {
      this.draggingVideoProgress = false;
      this.hideVideoProgressTooltip();
      if (progressEl.hasPointerCapture(event.pointerId)) {
        progressEl.releasePointerCapture(event.pointerId);
      }
    });

    this.registerDomEvent(progressEl, "keydown", (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        this.seekVideoByStep(-5);
      }

      if (event.key === "ArrowRight") {
        event.preventDefault();
        this.seekVideoByStep(5);
      }
    });

    return progressEl;
  }

  private registerVideoRangeHandle(handleEl: HTMLElement, edge: VideoRangeEdge): void {
    this.registerDomEvent(handleEl, "pointerdown", (event: PointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
      this.draggingVideoRangeEdge = edge;
      handleEl.setPointerCapture(event.pointerId);
      this.updateVideoRangeEdgeFromPointer(edge, event);
    });

    this.registerDomEvent(handleEl, "pointermove", (event: PointerEvent) => {
      if (this.draggingVideoRangeEdge !== edge) {
        return;
      }

      event.preventDefault();
      this.updateVideoRangeEdgeFromPointer(edge, event);
    });

    this.registerDomEvent(handleEl, "pointerup", (event: PointerEvent) => {
      if (this.draggingVideoRangeEdge === edge) {
        event.preventDefault();
        this.updateVideoRangeEdgeFromPointer(edge, event);
        this.draggingVideoRangeEdge = null;
        void this.persistVideoPlayback(this.currentPlayback);
      }

      if (handleEl.hasPointerCapture(event.pointerId)) {
        handleEl.releasePointerCapture(event.pointerId);
      }
    });

    this.registerDomEvent(handleEl, "pointercancel", (event: PointerEvent) => {
      if (this.draggingVideoRangeEdge === edge) {
        this.draggingVideoRangeEdge = null;
        this.hideVideoProgressTooltip();
        void this.persistVideoPlayback(this.currentPlayback);
      }

      if (handleEl.hasPointerCapture(event.pointerId)) {
        handleEl.releasePointerCapture(event.pointerId);
      }
    });
  }

  private createVideoButton(label: string, icon: string): HTMLButtonElement {
    const button = createEl("button", { cls: "og-gallery__video-button", attr: { type: "button" } });
    this.setButtonLabel(button, label);
    setIcon(button, icon);
    return button;
  }

  private createControls(): HTMLElement {
    const controlsEl = createDiv({ cls: "og-gallery__controls" });

    const previousButton = createArrowButton("previous", "left");
    const nextButton = createArrowButton("next", "right");
    this.setAccessibleTooltip(previousButton, "previous");
    this.setAccessibleTooltip(nextButton, "next");
    this.registerDomEvent(previousButton, "click", () => this.previous());
    this.registerDomEvent(nextButton, "click", () => this.next());

    controlsEl.append(previousButton, nextButton);
    return controlsEl;
  }

  private createCaption(): HTMLElement {
    const captionEl = createDiv({ cls: "og-gallery__caption" });
    this.setAccessibleTooltip(captionEl, "caption");
    this.captionEl = captionEl;

    const contentEl = createDiv({ cls: "og-gallery__caption-content" });
    contentEl.tabIndex = 0;
    this.captionContentEl = contentEl;

    // Hidden copies of a note line, one per reading mode. Themes style reading
    // view and Live Preview differently, so the caption measures the mode the
    // note is actually in instead of guessing.
    const probeEl = createDiv({ cls: "og-gallery__caption-probe" });
    probeEl.setAttribute("aria-hidden", "true");
    probeEl.appendChild(createReadingProbe());
    probeEl.appendChild(createLivePreviewProbe());
    this.captionProbeEl = probeEl;

    const openButtonEl = createEl("button", { cls: "og-gallery__caption-open", attr: { type: "button" } });
    this.setButtonLabel(openButtonEl, "caption note");
    setIcon(openButtonEl, "file-text");
    this.captionOpenButtonEl = openButtonEl;
    const resizeHandleEl = this.createResizeHandle("caption_size");
    this.captionResizeHandleEl = resizeHandleEl;

    this.registerDomEvent(contentEl, "click", (event: MouseEvent) => {
      const target = eventElement(event);
      if (target?.closest("a.internal-link")) {
        return;
      }

      const checkboxEl = target?.closest<HTMLInputElement>("input.task-list-item-checkbox") ?? null;
      if (checkboxEl) {
        event.stopPropagation();
        void this.toggleCaptionTask(checkboxEl);
        return;
      }

      this.startCaptionEditing();
    });

    this.registerDomEvent(contentEl, "input", () => {
      void this.saveCaptionEdit();
    });

    this.registerDomEvent(contentEl, "blur", () => {
      void this.finishCaptionEditing();
    });

    this.registerDomEvent(openButtonEl, "click", (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      void this.openCurrentCaption(Keymap.isModEvent(event));
    });

    captionEl.append(probeEl, contentEl, openButtonEl, resizeHandleEl);
    return captionEl;
  }

  private createResizeHandle(option: GallerySizeOption): HTMLElement {
    const handleEl = createDiv({
      cls: `og-gallery__resize-handle og-gallery__resize-handle--${option === "view_height" ? "view" : "caption"}`,
    });
    handleEl.setAttribute("role", "separator");
    handleEl.setAttribute("aria-orientation", "horizontal");

    this.registerDomEvent(handleEl, "pointerdown", (event: PointerEvent) => this.startResize(option, handleEl, event));
    this.registerDomEvent(handleEl, "pointermove", (event: PointerEvent) => this.updateResize(event));
    this.registerDomEvent(handleEl, "pointerup", (event: PointerEvent) => this.finishResize(event, true));
    this.registerDomEvent(handleEl, "pointercancel", (event: PointerEvent) => this.finishResize(event, false));

    return handleEl;
  }

  private startResize(option: GallerySizeOption, handleEl: HTMLElement, event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();

    const layout = this.captionLayout;
    if (option === "caption_size" && layout?.mode !== "stored") {
      return;
    }

    const placement = layout?.placement ?? "bottom";
    this.resizeState = {
      option,
      placement,
      pointerId: event.pointerId,
      handleEl,
      startX: event.clientX,
      startY: event.clientY,
      startSize: option === "view_height" ? this.config.viewHeight : layout?.size ?? this.config.captionSize,
    };
    this.rootEl?.classList.add("is-resizing");
    this.rootEl?.classList.toggle("is-resizing-width", option === "caption_size" && isSideCaption(placement));
    handleEl.setPointerCapture(event.pointerId);
  }

  private updateResize(event: PointerEvent): void {
    if (!this.resizeState || event.pointerId !== this.resizeState.pointerId) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const { option, placement, startX, startY, startSize } = this.resizeState;
    const delta = resizeHandleDelta(option, placement, event.clientX - startX, event.clientY - startY);
    this.applyGallerySize(option, startSize + delta);
  }

  private finishResize(event: PointerEvent, persist: boolean): void {
    if (!this.resizeState || event.pointerId !== this.resizeState.pointerId) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const { option, handleEl } = this.resizeState;
    const nextValue = option === "view_height" ? this.config.viewHeight : this.config.captionSize;
    if (handleEl.hasPointerCapture(event.pointerId)) {
      handleEl.releasePointerCapture(event.pointerId);
    }

    this.resizeState = null;
    this.rootEl?.classList.remove("is-resizing", "is-resizing-width");
    if (persist) {
      void this.saveSizeOption?.(option, nextValue);
    }
  }

  private applyGallerySize(option: GallerySizeOption, value: number): void {
    if (option === "view_height") {
      const nextValue = Math.round(clamp(value, MIN_VIEW_HEIGHT, MAX_GALLERY_SIZE));
      this.config.viewHeight = nextValue;
      this.rootEl?.setCssProps({ "--og-view-height": `${nextValue}px` });
      this.applyRotation(this.currentRotation);
      this.updateOverlayControlsLayout();
      return;
    }

    const placement = this.config.caption;
    if (!placement) {
      return;
    }

    // The resolver clamps the size, so a drag stops at the minimum caption
    // width and at the minimum media width instead of switching placement.
    const layout = resolveCaptionLayout(placement, value, this.rootEl?.clientWidth ?? 0, this.isInHoverPopover());
    if (layout.mode !== "stored") {
      return;
    }

    this.config.captionSize = layout.size;
    this.updateCaptionLayout();
  }

  /**
   * Applies the caption placement that fits the current widget width. A side
   * caption that leaves the media too little room moves to the bottom and gets
   * back to its side once the widget is wide enough again. In a hover popover
   * a side caption stays on its side and takes half of the widget.
   */
  private updateCaptionLayout(): void {
    const requested = this.config.caption;
    if (!requested || !this.rootEl) {
      return;
    }

    const layout = resolveCaptionLayout(
      requested,
      this.config.captionSize,
      this.rootEl.clientWidth,
      this.isInHoverPopover(),
    );
    const current = this.captionLayout;
    if (current?.placement === layout.placement && current.size === layout.size && current.mode === layout.mode) {
      return;
    }

    this.captionLayout = layout;
    for (const placement of CAPTION_PLACEMENTS) {
      this.rootEl.classList.toggle(`og-gallery--caption-${placement}`, placement === layout.placement);
    }
    this.rootEl.classList.toggle("is-caption-fixed", layout.mode !== "stored");
    this.rootEl.setCssProps({ "--og-caption-size": `${layout.size}px` });
    this.captionResizeHandleEl?.setAttribute(
      "aria-orientation",
      isSideCaption(layout.placement) ? "vertical" : "horizontal",
    );
  }

  private setInputActive(active: boolean): void {
    this.inputActive = active;
  }

  private async toggleFullscreen(): Promise<void> {
    if (!this.rootEl) {
      return;
    }

    if (this.fullscreen) {
      this.fullscreen.exit();
      return;
    }

    try {
      this.fullscreen = await enterGalleryFullscreen(this.rootEl, () => {
        this.fullscreen = null;
      });
      this.setInputActive(true);
      this.activateKeyboardTarget?.(this);
    } catch {
      // Fullscreen can be blocked by the host app or OS permissions.
    }
  }

  private next(): void {
    this.state.currentIndex = nextIndex(this.state);
    this.updateView();
  }

  private previous(): void {
    this.state.currentIndex = previousIndex(this.state);
    this.updateView();
  }

  private goTo(index: number): void {
    this.state.currentIndex = goToIndex(this.state, index);
    this.updateView();
  }

  /**
   * Watches the widget and the viewport. The widget width decides the caption
   * placement; the viewport size, which a side caption changes on its own,
   * decides the navigation layout, the overlay controls layout, and the box of
   * quarter-rotated media.
   *
   * The observer comes from the window that holds the gallery. An observer of
   * the main window reports elements of a popout window only when the main
   * window paints, so a popout gallery could keep the layout it got while the
   * popout was still opening. Moving the gallery to another window creates a
   * new observer there.
   */
  /**
   * Whether the gallery is shown inside an Obsidian hover popover (page
   * preview). Checked on every layout pass: the popover inserts the rendered
   * note after the gallery is built.
   */
  private isInHoverPopover(): boolean {
    return Boolean(this.rootEl?.closest(".hover-popover"));
  }

  private observeWidgetSize(): void {
    const root = this.rootEl;
    if (!root) {
      return;
    }

    this.sizeObserver?.disconnect();
    this.sizeObserver = null;
    const win = root.win as Window & typeof globalThis;
    if (typeof win.ResizeObserver === "function") {
      this.sizeObserver = new win.ResizeObserver(() => this.updateSizeLayouts());
      this.sizeObserver.observe(root);
      if (this.viewportEl) {
        this.sizeObserver.observe(this.viewportEl);
      }
    }

    this.updateSizeLayouts();
  }

  private updateSizeLayouts(): void {
    this.updateCaptionLayout();
    this.updateNavigationLayout();
    this.applyRotation(this.currentRotation);
    this.updateOverlayControlsLayout();
  }

  private updateOverlayControlsLayout(): void {
    if (!this.viewportEl) {
      return;
    }

    const item = this.items[this.state.currentIndex];
    const isVideo = item?.kind === "video";
    const mediaActionCount = this.config.view === "crop" ? 3 : 1;
    const nextLayout = isVideo
      ? chooseOverlayControlsLayout({
        viewportWidth: this.viewportEl.clientWidth,
        viewportHeight: this.viewportEl.clientHeight,
        videoButtonCount: 3,
        mediaActionCount,
      })
      : "normal";

    this.overlayControlsLayout = nextLayout;
    for (const layout of ["normal", "compact", "ultra", "hidden"] as const) {
      this.viewportEl.classList.toggle(`og-gallery__viewport--overlay-${layout}`, nextLayout === layout);
    }
  }

  private updateNavigationLayout(): void {
    if (!this.navEl) {
      return;
    }

    const nextLayout = chooseTopNavigationLayout(
      this.config.navigation,
      this.items.length,
      this.getNavigationAvailableWidth(),
    );
    this.navigationLayout = nextLayout;
    this.navEl.classList.toggle("is-rail", nextLayout === "rail");
    this.navEl.classList.toggle("is-dots", nextLayout === "dots");
    this.navEl.classList.toggle("is-preview", nextLayout === "preview");
    this.navEl.classList.toggle("is-counter", nextLayout === "counter");
    this.updateNavigationPosition();
    this.scrollPreviewToCurrent();
  }

  /**
   * Scrolls the preview strip to the current thumbnail. The strip is
   * scrolled directly: `scrollIntoView()` would also scroll the note, and a
   * gallery reopened on a far slide would pull the note to itself.
   */
  private scrollPreviewToCurrent(): void {
    const stripEl = this.previewStripEl;
    const buttonEl = this.previewButtonEls[this.state.currentIndex];
    if (this.navigationLayout !== "preview" || !stripEl || !buttonEl) {
      return;
    }

    const stripRect = stripEl.getBoundingClientRect();
    const buttonRect = buttonEl.getBoundingClientRect();
    const buttonStart = buttonRect.left - stripRect.left + stripEl.scrollLeft;
    stripEl.scrollLeft = nearestStripScroll(stripEl.scrollLeft, stripEl.clientWidth, buttonStart, buttonRect.width);
  }

  private getNavigationAvailableWidth(): number {
    // The navigation lives inside the viewport, which a side caption narrows.
    const viewportWidth = this.viewportEl?.clientWidth ?? 0;
    if (viewportWidth > 0) {
      return Math.max(0, viewportWidth - 96);
    }

    return this.navEl?.clientWidth ?? 0;
  }

  private updateNavigationPosition(): void {
    this.navCounterEl?.setText(formatNavigationCounter(this.state.currentIndex, this.items.length));

    if (!this.navRailEl || !this.navThumbEl) {
      return;
    }

    const maxIndex = Math.max(0, this.items.length - 1);
    const progress = maxIndex === 0 ? 0 : this.state.currentIndex / maxIndex;
    this.navThumbEl.setCssProps({ "--og-nav-progress": String(progress) });
    this.navRailEl.setAttribute("aria-valuenow", String(this.state.currentIndex + 1));
  }

  private goToIndexFromNavigationPointer(event: PointerEvent): void {
    if (!this.navRailEl || this.items.length <= 1) {
      return;
    }

    const rect = this.navRailEl.getBoundingClientRect();
    this.goTo(navigationPointerToIndex(this.items.length, event.clientX - rect.left, rect.width));
  }

  private updateView(): void {
    const item = this.items[this.state.currentIndex];

    if (!item) {
      return;
    }

    this.hideVideoProgressTooltip();
    this.pauseCurrentVideo();
    this.ensureMediaElement(item);
    this.updateOverlayControlsLayout();
    const resourcePath = this.getResourcePath(item.path);
    if (!resourcePath) {
      this.mediaEl?.removeAttribute("src");
      this.mediaEl?.setAttribute("aria-label", `Unable to load ${item.name}`);
      return;
    }

    if (this.mediaEl?.instanceOf(HTMLImageElement)) {
      this.mediaEl.src = resourcePath;
      this.mediaEl.alt = item.name;
    } else if (this.mediaEl?.instanceOf(HTMLVideoElement)) {
      this.mediaEl.src = resourcePath;
      this.mediaEl.removeAttribute("aria-label");
      this.mediaEl.load();
    }

    // The media element may be reused for the next item, so reset rotation and
    // crop without the transition and keep transitions off until the stored
    // state of the new item is applied: a slide must not spin or zoom into place.
    this.mediaEl?.classList.add("is-settling");
    this.currentRotation = 0;
    this.setVisualRotation(0);
    this.applyCrop(DEFAULT_CROP);
    this.applyVideoPlayback(DEFAULT_VIDEO_PLAYBACK);

    this.dotEls.forEach((dotEl, index) => {
      dotEl.classList.toggle("is-active", index === this.state.currentIndex);
      dotEl.setAttribute("aria-current", index === this.state.currentIndex ? "true" : "false");
    });
    this.previewButtonEls.forEach((buttonEl, index) => {
      const active = index === this.state.currentIndex;
      buttonEl.classList.toggle("is-active", active);
      buttonEl.setAttribute("aria-current", active ? "true" : "false");
    });
    this.scrollPreviewToCurrent();
    this.updateNavigationPosition();
    this.onItemShown?.(item, this.state.currentIndex);

    this.captionLoading = this.loadCaption(item);
  }

  private async loadCaption(item: GalleryItem): Promise<void> {
    try {
      await this.updateCaption(item);
    } catch (error) {
      this.reportError?.(`cannot load the caption of ${item.name}.`, error);
      if (this.items[this.state.currentIndex] === item) {
        this.settleMedia();
      }
    }
  }

  private ensureMediaElement(item: GalleryItem): void {
    if (!this.viewportEl) {
      return;
    }

    const expectedTag = item.kind === "video" ? "VIDEO" : "IMG";
    if (this.mediaEl?.tagName === expectedTag) {
      this.viewportEl.classList.toggle("is-video", item.kind === "video");
      this.viewportEl.classList.toggle("is-image", item.kind === "image");
      return;
    }

    this.pauseCurrentVideo();
    this.mediaEl?.remove();

    this.mediaEl = item.kind === "video"
      ? this.createVideoElement()
      : this.createImageElement();
    this.viewportEl.prepend(this.mediaEl);
    this.viewportEl.classList.toggle("is-video", item.kind === "video");
    this.viewportEl.classList.toggle("is-image", item.kind === "image");
    this.updateVideoControls();
  }

  private createImageElement(): HTMLImageElement {
    const imageEl = createEl("img", { cls: "og-gallery__media" });
    imageEl.loading = "lazy";
    imageEl.decoding = "async";
    imageEl.draggable = false;
    this.registerDomEvent(imageEl, "dragstart", (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
    });
    return imageEl;
  }

  private createVideoElement(): HTMLVideoElement {
    const videoEl = createEl("video", { cls: "og-gallery__media" });
    videoEl.preload = "metadata";
    videoEl.controls = false;
    videoEl.playsInline = true;
    videoEl.draggable = false;

    this.registerDomEvent(videoEl, "timeupdate", () => this.handleVideoTimeUpdate());
    this.registerDomEvent(videoEl, "durationchange", () => {
      this.syncVideoToPlaybackRange(videoEl);
      this.updateVideoProgress();
    });
    this.registerDomEvent(videoEl, "play", () => this.updateVideoControls());
    this.registerDomEvent(videoEl, "pause", () => this.updateVideoControls());
    this.registerDomEvent(videoEl, "ended", () => this.updateVideoControls());

    return videoEl;
  }

  private syncCaptionTypography(): void {
    if (!this.captionProbeEl || !this.captionEl) {
      return;
    }

    const livePreview = Boolean(this.containerEl.closest(".markdown-source-view"));
    const scope = this.captionProbeEl.querySelector<HTMLElement>(
      livePreview ? ".og-gallery__caption-probe-live" : ".og-gallery__caption-probe-reading",
    );
    const lineEl = scope?.querySelector<HTMLElement>(".og-gallery__caption-probe-line");
    const checkboxEl = scope?.querySelector<HTMLElement>("input.task-list-item-checkbox");
    if (!lineEl || !checkboxEl) {
      return;
    }

    const line = window.getComputedStyle(lineEl);
    if (!line.fontSize) {
      // Computed styles stay empty until the gallery is attached to the document.
      return;
    }

    const checkbox = window.getComputedStyle(checkboxEl);
    const captionStyle = this.captionEl.style;
    captionStyle.setProperty("--og-caption-text-size", line.fontSize);
    captionStyle.setProperty("--og-caption-text-family", line.fontFamily);
    captionStyle.setProperty("--og-caption-text-color", line.color);
    captionStyle.setProperty("--og-caption-text-line-height", line.lineHeight);
    captionStyle.setProperty("--og-caption-checkbox-size", checkbox.width);
    captionStyle.setProperty("--og-caption-checkbox-align", checkbox.verticalAlign);
    captionStyle.setProperty("--og-caption-checkbox-top", checkbox.position === "static" ? "0px" : checkbox.top);
    captionStyle.setProperty("--og-caption-checkbox-margin", checkbox.marginInlineEnd);
  }

  private async updateCaption(item: GalleryItem): Promise<void> {
    this.syncCaptionTypography();
    this.win.requestAnimationFrame(() => this.syncCaptionTypography());
    const token = (this.captionRenderToken += 1);
    this.captionEditing = false;
    this.captionState = null;
    if (this.captionEl && this.captionContentEl) {
      this.captionContentEl.contentEditable = "false";
      this.captionContentEl.classList.remove("markdown-preview-view", "markdown-rendered");
      this.captionContentEl.removeAttribute("data-placeholder");
      this.captionContentEl.empty();
      this.captionContentEl.textContent = "Loading caption...";
      this.captionEl.classList.remove("is-disabled", "is-editing", "is-empty");
      this.captionOpenButtonEl?.classList.add("is-hidden");
    }

    const caption = await this.getCaption?.(item);
    if (token !== this.captionRenderToken) {
      return;
    }

    this.captionState = caption ?? {
      status: "unconfigured",
      path: null,
      body: "",
      exists: false,
      rotation: 0,
      playback: DEFAULT_VIDEO_PLAYBACK,
      crop: DEFAULT_CROP,
    };

    this.applyRotation(this.captionState.rotation);
    this.applyCrop(this.captionState.crop);
    this.applyVideoPlayback(this.captionState.playback);
    this.settleMedia();

    if (!this.captionEl || !this.captionContentEl) {
      return;
    }

    if (!caption || caption.status === "unconfigured") {
      delete this.captionEl.dataset.captionPath;
      this.captionEl.classList.add("is-disabled", "is-empty");
      this.captionContentEl.empty();
      appendEmphasisLine(this.captionContentEl, "choose directory for gallery captions storage");
      appendEmphasisLine(this.captionContentEl, "Settings > Community plugins > Caption Gallery Slider > Caption folder");
      return;
    }

    this.captionEl.dataset.captionPath = caption.path;
    this.captionOpenButtonEl?.classList.remove("is-hidden");

    if (!caption.body) {
      this.captionEl.classList.add("is-empty");
      this.captionContentEl.empty();
      const placeholderEl = createEl("em", { text: "Insert caption" });
      this.captionContentEl.appendChild(placeholderEl);
      return;
    }

    this.captionEl.classList.remove("is-empty");
    this.captionContentEl.empty();

    if (this.renderCaptionMarkdown) {
      await this.renderCaptionMarkdown(caption.body, this.captionContentEl, caption.path, this);
      return;
    }

    this.captionContentEl.textContent = caption.body;
  }

  private async toggleCaptionTask(checkboxEl: HTMLInputElement): Promise<void> {
    const item = this.items[this.state.currentIndex];
    if (this.captionEditing || !this.captionContentEl || !item || !this.saveCaption || !this.captionState) {
      return;
    }

    if (this.captionState.status === "unconfigured") {
      return;
    }

    const checkboxes = Array.from(
      this.captionContentEl.querySelectorAll<HTMLInputElement>("input.task-list-item-checkbox"),
    );
    const taskIndex = checkboxes.indexOf(checkboxEl);
    if (taskIndex < 0) {
      return;
    }

    // The browser already applied the new state before this handler ran.
    const checked = checkboxEl.checked;
    const body = toggleCaptionTask(this.captionState.body, taskIndex, checked);
    if (body === null) {
      checkboxEl.checked = !checked;
      return;
    }

    const listItemEl = checkboxEl.closest("li");
    listItemEl?.setAttribute("data-task", checked ? "x" : " ");
    listItemEl?.classList.toggle("is-checked", checked);

    const token = (this.captionSaveToken += 1);
    let nextState: CaptionState;
    try {
      nextState = await this.saveCaption(item, body);
    } catch (error) {
      this.reportError?.(`cannot save the caption of ${item.name}.`, error);
      return;
    }

    if (token !== this.captionSaveToken) {
      return;
    }

    this.captionState = nextState;
  }

  private startCaptionEditing(): void {
    const item = this.items[this.state.currentIndex];
    if (!this.captionEl || !this.captionContentEl || !item || this.captionEditing) {
      return;
    }

    if (!this.captionState || this.captionState.status === "unconfigured") {
      return;
    }

    this.captionEditing = true;
    this.captionEl.classList.add("is-editing");
    this.captionEl.classList.remove("is-empty");
    // The caption is Markdown source. "plaintext-only" makes paste and drop
    // insert the text/plain flavour: Obsidian puts the Markdown source there,
    // while "true" would insert its rendered HTML, and innerText would save
    // `[[note|alias]]` as the bare alias.
    this.captionContentEl.contentEditable = "plaintext-only";
    this.captionContentEl.classList.remove("markdown-preview-view", "markdown-rendered");
    this.captionContentEl.empty();
    this.captionContentEl.textContent = this.captionState.body;
    this.captionContentEl.focus({ preventScroll: true });
    placeCaretAtEnd(this.captionContentEl);
  }

  private async saveCaptionEdit(): Promise<void> {
    const item = this.items[this.state.currentIndex];
    if (!this.captionEditing || !this.captionContentEl || !item || !this.saveCaption || !this.captionState) {
      return;
    }

    if (this.captionState.status === "unconfigured") {
      return;
    }

    const body = readEditableText(this.captionContentEl);
    if (!this.captionState.exists && body.length === 0) {
      return;
    }

    const token = (this.captionSaveToken += 1);
    let nextState: CaptionState;
    try {
      nextState = await this.saveCaption(item, body);
    } catch (error) {
      this.reportError?.(`cannot save the caption of ${item.name}.`, error);
      return;
    }

    if (token !== this.captionSaveToken) {
      return;
    }

    this.captionState = nextState;
    this.captionOpenButtonEl?.classList.remove("is-hidden");
    if (this.captionEl && nextState.path) {
      this.captionEl.dataset.captionPath = nextState.path;
    }
  }

  private async finishCaptionEditing(): Promise<void> {
    if (!this.captionEditing) {
      return;
    }

    this.captionEditing = false;
    this.captionEl?.classList.remove("is-editing");
    if (this.captionContentEl) {
      this.captionContentEl.contentEditable = "false";
    }

    const item = this.items[this.state.currentIndex];
    if (item) {
      await this.updateCaption(item);
    }
  }

  private async openCurrentCaption(newLeaf: PaneType | boolean): Promise<void> {
    const item = this.items[this.state.currentIndex];
    if (!item || !this.openCaption) {
      return;
    }

    await this.openCaption(item, newLeaf);
  }

  private async rotateCurrentMedia(): Promise<void> {
    const item = this.items[this.state.currentIndex];
    if (!item || !this.rotateCaption) {
      return;
    }

    // Start from the stored state of this slide, not from the placeholder
    // angle shown while the caption note is still loading.
    await this.captionLoading;
    if (this.items[this.state.currentIndex] !== item) {
      return;
    }

    // What the user sees is the source of truth: one click is one quarter turn
    // from the visible angle, even while an earlier save is still running.
    const nextRotation = normalizeRotation(this.currentRotation + 90);
    const token = (this.rotationSaveToken += 1);
    this.applyRotation(nextRotation);

    let nextState: CaptionState;
    try {
      nextState = await this.rotateCaption(item, nextRotation);
    } catch (error) {
      this.reportError?.(`cannot save the rotation of ${item.name}.`, error);
      if (token === this.rotationSaveToken && this.items[this.state.currentIndex] === item) {
        this.revertRotation();
      }
      return;
    }

    if (token !== this.rotationSaveToken || this.items[this.state.currentIndex] !== item) {
      return;
    }

    if (nextState.status === "unconfigured") {
      this.revertRotation();
      return;
    }

    this.captionState = nextState;
    this.applyRotation(nextState.rotation);
    this.applyCrop(nextState.crop);
    this.captionOpenButtonEl?.classList.remove("is-hidden");
    if (this.captionEl && nextState.path) {
      this.captionEl.dataset.captionPath = nextState.path;
    }
  }

  /** Turns the media back to the last rotation that is actually stored. */
  private revertRotation(): void {
    const storedRotation = this.captionState?.rotation ?? 0;
    this.setVisualRotation(counterclockwiseRotationAngle(this.currentRotation, storedRotation));
  }

  /**
   * Applies a persisted rotation (0, 90, 180 or 270). The rendered angle is
   * chosen so that the transition always turns clockwise, so it may exceed 360.
   */
  private applyRotation(rotation: number): void {
    this.setVisualRotation(clockwiseRotationAngle(this.currentRotation, rotation));
  }

  /** Turns the media transitions back on once a state that must not animate is in place. */
  private settleMedia(): void {
    if (!this.mediaEl?.classList.contains("is-settling")) {
      return;
    }

    // Flush the pending style so the state applied without transition sticks.
    void this.mediaEl.offsetWidth;
    this.mediaEl.classList.remove("is-settling");
  }

  private setVisualRotation(angle: number): void {
    if (!this.mediaEl) {
      return;
    }

    this.currentRotation = angle;
    this.mediaEl.setCssProps({ "--og-media-rotation": `${angle}deg` });
    const rotatedQuarter = angle % 180 !== 0;
    this.mediaEl.classList.toggle("is-rotated-quarter", rotatedQuarter);

    if (rotatedQuarter && this.viewportEl) {
      this.mediaEl.setCssProps({
        "--og-media-box-width": `${this.viewportEl.clientHeight}px`,
        "--og-media-box-height": `${this.viewportEl.clientWidth}px`,
      });
    } else {
      this.mediaEl.style.removeProperty("--og-media-box-width");
      this.mediaEl.style.removeProperty("--og-media-box-height");
    }
  }

  private applyCrop(crop: CaptionCrop): void {
    this.currentCrop = crop;
    if (!this.mediaEl) {
      return;
    }

    this.mediaEl.setCssProps({
      "--og-media-crop-zoom": String(crop.zoom),
      "--og-media-focus-x": `${crop.x - 50}%`,
      "--og-media-focus-y": `${crop.y - 50}%`,
    });
    this.mediaEl.setCssStyles({ objectPosition: `${crop.x}% ${crop.y}%` });
    this.zoomOutButtonEl?.toggleAttribute("disabled", crop.zoom <= 1);
  }

  private canAdjustCrop(): boolean {
    return this.config.view === "crop" && Boolean(this.mediaEl && this.items[this.state.currentIndex]);
  }

  private adjustCropZoom(delta: number, persist: boolean): void {
    if (!this.canAdjustCrop()) {
      return;
    }

    this.applyCrop(zoomCrop(this.currentCrop, delta));
    this.markCropZoomInteraction();
    if (persist) {
      this.queuePersistCrop();
    }
  }

  private startCropPress(event: PointerEvent): void {
    if (!this.canAdjustCrop() || event.button !== 0 || isViewportControlTarget(event)) {
      return;
    }

    this.clearCropDragTimer();
    this.cropDragState = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
      activated: false,
      timer: this.win.setTimeout(() => {
        if (!this.cropDragState || this.cropDragState.pointerId !== event.pointerId || !this.viewportEl) {
          return;
        }

        this.cropDragState.activated = true;
        this.cropDragState.timer = null;
        this.viewportEl.setPointerCapture(event.pointerId);
        this.rootEl?.classList.add("is-crop-dragging");
      }, CROP_LONG_PRESS_MS),
    };
  }

  private updateCropPress(event: PointerEvent): void {
    if (!this.cropDragState || this.cropDragState.pointerId !== event.pointerId || !this.cropDragState.activated || !this.viewportEl) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const deltaX = event.clientX - this.cropDragState.lastX;
    const deltaY = event.clientY - this.cropDragState.lastY;
    this.cropDragState.lastX = event.clientX;
    this.cropDragState.lastY = event.clientY;
    this.applyCrop(panCropByPixels(
      this.currentCrop,
      deltaX,
      deltaY,
      this.viewportEl.clientWidth,
      this.viewportEl.clientHeight,
      this.currentRotation,
    ));
  }

  private finishCropPress(event: PointerEvent, persist: boolean): boolean {
    if (!this.cropDragState || this.cropDragState.pointerId !== event.pointerId) {
      return false;
    }

    const wasActivated = this.cropDragState.activated;
    this.clearCropDragTimer();
    if (this.viewportEl?.hasPointerCapture(event.pointerId)) {
      this.viewportEl.releasePointerCapture(event.pointerId);
    }
    this.rootEl?.classList.remove("is-crop-dragging");
    this.cropDragState = null;

    if (!wasActivated) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();
    this.suppressViewportClick = true;
    if (persist) {
      this.queuePersistCrop();
    }
    return true;
  }

  private markCropZoomInteraction(): void {
    this.rootEl?.classList.add("is-crop-zooming");
    this.clearCropZoomCursorTimer();
    this.cropZoomCursorTimer = this.win.setTimeout(() => {
      this.rootEl?.classList.remove("is-crop-zooming");
      this.cropZoomCursorTimer = null;
    }, CROP_INTERACTION_CURSOR_MS);
  }

  private queuePersistCrop(): void {
    this.clearCropPersistTimer();
    this.cropPersistTimer = this.win.setTimeout(() => {
      this.cropPersistTimer = null;
      void this.persistCrop(this.currentCrop);
    }, 260);
  }

  private async persistCrop(crop: CaptionCrop): Promise<void> {
    const item = this.items[this.state.currentIndex];
    if (!item || !this.saveCrop) {
      return;
    }

    let nextState: CaptionState;
    try {
      nextState = await this.saveCrop(item, crop);
    } catch (error) {
      this.reportError?.(`cannot save the crop of ${item.name}.`, error);
      if (this.items[this.state.currentIndex] === item) {
        this.applyCrop(this.captionState?.crop ?? DEFAULT_CROP);
      }
      return;
    }

    if (this.items[this.state.currentIndex] !== item || nextState.status === "unconfigured") {
      return;
    }

    this.captionState = nextState;
    this.applyCrop(nextState.crop);
    this.captionOpenButtonEl?.classList.remove("is-hidden");
    if (this.captionEl && nextState.path) {
      this.captionEl.dataset.captionPath = nextState.path;
    }
  }

  private clearCropDragTimer(): void {
    if (this.cropDragState?.timer) {
      this.win.clearTimeout(this.cropDragState.timer);
      this.cropDragState.timer = null;
    }
  }

  private clearCropPersistTimer(): void {
    if (this.cropPersistTimer) {
      this.win.clearTimeout(this.cropPersistTimer);
      this.cropPersistTimer = null;
    }
  }

  private clearCropZoomCursorTimer(): void {
    if (this.cropZoomCursorTimer) {
      this.win.clearTimeout(this.cropZoomCursorTimer);
      this.cropZoomCursorTimer = null;
    }
  }

  private applyVideoPlayback(playback: CaptionVideoPlayback): void {
    this.currentPlayback = playback;
    const videoEl = this.getCurrentVideoElement();
    if (!videoEl) {
      this.updateVideoControls();
      return;
    }

    videoEl.muted = playback.muted;
    videoEl.loop = false;
    this.syncVideoToPlaybackRange(videoEl);
    if (playback.autoplay) {
      void videoEl.play().catch(() => {
        this.updateVideoControls();
      });
    } else {
      videoEl.pause();
    }
    this.updateVideoControls();
  }

  private async toggleVideoPlayback(): Promise<void> {
    const videoEl = this.getCurrentVideoElement();
    if (!videoEl) {
      return;
    }

    if (videoEl.paused) {
      this.syncVideoToPlaybackRange(videoEl);
      await videoEl.play().catch(() => undefined);
      await this.persistVideoPlayback({ ...this.currentPlayback, autoplay: true });
    } else {
      videoEl.pause();
      await this.persistVideoPlayback({ ...this.currentPlayback, autoplay: false });
    }

    this.updateVideoControls();
  }

  private async toggleVideoMuted(): Promise<void> {
    const videoEl = this.getCurrentVideoElement();
    if (!videoEl) {
      return;
    }

    const playback = { ...this.currentPlayback, muted: !videoEl.muted };
    videoEl.muted = playback.muted;
    await this.persistVideoPlayback(playback);
    this.updateVideoControls();
  }

  private async toggleVideoLoop(): Promise<void> {
    const videoEl = this.getCurrentVideoElement();
    if (!videoEl) {
      return;
    }

    const playback = { ...this.currentPlayback, loop: !this.currentPlayback.loop };
    await this.persistVideoPlayback(playback);
    this.updateVideoControls();
  }

  private async persistVideoPlayback(playback: CaptionVideoPlayback): Promise<void> {
    const item = this.items[this.state.currentIndex];
    this.currentPlayback = playback;
    if (!item || item.kind !== "video" || !this.saveVideoPlayback) {
      return;
    }

    let nextState: CaptionState;
    try {
      nextState = await this.saveVideoPlayback(item, playback);
    } catch (error) {
      this.reportError?.(`cannot save the playback settings of ${item.name}.`, error);
      return;
    }

    if (this.items[this.state.currentIndex] !== item || nextState.status === "unconfigured") {
      return;
    }

    this.captionState = nextState;
    this.currentPlayback = nextState.playback;
    this.captionOpenButtonEl?.classList.remove("is-hidden");
    if (this.captionEl && nextState.path) {
      this.captionEl.dataset.captionPath = nextState.path;
    }
  }

  private seekVideoFromProgressPointer(event: PointerEvent): void {
    const videoEl = this.getCurrentVideoElement();
    if (!videoEl || !this.videoProgressEl || !Number.isFinite(videoEl.duration) || videoEl.duration <= 0) {
      return;
    }

    const rect = this.videoProgressEl.getBoundingClientRect();
    const range = this.getCurrentVideoRange(videoEl);
    const pointerTime = videoProgressPointerTime(event.clientX, rect.left, rect.width, videoEl.duration);
    videoEl.currentTime = clamp(pointerTime, range.start, range.end);
    this.updateVideoProgress();
  }

  private updateVideoRangeEdgeFromPointer(edge: VideoRangeEdge, event: PointerEvent): void {
    const videoEl = this.getCurrentVideoElement();
    if (!videoEl || !this.videoProgressEl || !Number.isFinite(videoEl.duration) || videoEl.duration <= 0) {
      this.hideVideoProgressTooltip();
      return;
    }

    const rect = this.videoProgressEl.getBoundingClientRect();
    const currentRange = this.getCurrentVideoRange(videoEl);
    const pointerTime = videoProgressPointerTime(event.clientX, rect.left, rect.width, videoEl.duration);
    const edgeTime = clampVideoRangeEdge(edge, pointerTime, currentRange, videoEl.duration);
    const nextPlayback: CaptionVideoPlayback = {
      ...this.currentPlayback,
      [edge]: edgeTime,
    };
    const nextRange = normalizeVideoTimeRange(videoEl.duration, nextPlayback.start, nextPlayback.end);

    this.currentPlayback = {
      ...nextPlayback,
      start: nextRange.start,
      end: nextRange.end,
    };
    videoEl.currentTime = clamp(videoEl.currentTime, nextRange.start, nextRange.end);
    this.updateVideoProgress();
    this.updateVideoProgressTooltip(event, edgeTime);
  }

  private updateVideoProgressTooltip(event: PointerEvent, explicitTime?: number): void {
    const videoEl = this.getCurrentVideoElement();
    if (
      !videoEl
      || !this.videoProgressEl
      || !this.videoProgressTooltipEl
      || !this.rootEl
      || !Number.isFinite(videoEl.duration)
      || videoEl.duration <= 0
    ) {
      this.hideVideoProgressTooltip();
      return;
    }

    const railRect = this.videoProgressEl.getBoundingClientRect();
    const rootRect = this.rootEl.getBoundingClientRect();
    const time = explicitTime ?? videoProgressPointerTime(event.clientX, railRect.left, railRect.width, videoEl.duration);
    const tooltipX = clamp(event.clientX - rootRect.left, 30, Math.max(30, rootRect.width - 30));
    const tooltipY = clamp(event.clientY - rootRect.top, 20, Math.max(20, rootRect.height - 6));

    this.videoProgressTooltipEl.textContent = formatVideoProgressTime(time);
    this.videoProgressTooltipEl.setCssStyles({
      left: `${tooltipX}px`,
      top: `${tooltipY}px`,
    });
    this.videoProgressTooltipEl.classList.add("is-visible");
  }

  private hideVideoProgressTooltip(): void {
    this.videoProgressTooltipEl?.classList.remove("is-visible");
  }

  private isPointerInsideVideoProgress(event: PointerEvent): boolean {
    if (!this.videoProgressEl) {
      return false;
    }

    const rect = this.videoProgressEl.getBoundingClientRect();
    return event.clientX >= rect.left
      && event.clientX <= rect.right
      && event.clientY >= rect.top
      && event.clientY <= rect.bottom;
  }

  private seekVideoByStep(seconds: number): void {
    const videoEl = this.getCurrentVideoElement();
    if (!videoEl || !Number.isFinite(videoEl.duration) || videoEl.duration <= 0) {
      return;
    }

    const range = this.getCurrentVideoRange(videoEl);
    videoEl.currentTime = clamp(videoEl.currentTime + seconds, range.start, range.end);
    this.updateVideoProgress();
  }

  private handleVideoTimeUpdate(): void {
    const videoEl = this.getCurrentVideoElement();
    if (!videoEl || !Number.isFinite(videoEl.duration) || videoEl.duration <= 0) {
      this.updateVideoProgress();
      return;
    }

    const range = this.getCurrentVideoRange(videoEl);
    if (videoEl.currentTime < range.start) {
      videoEl.currentTime = range.start;
    }

    if (videoEl.currentTime >= range.end) {
      if (this.currentPlayback.loop) {
        videoEl.currentTime = range.start;
        if (videoEl.paused) {
          void videoEl.play().catch(() => undefined);
        }
      } else {
        videoEl.currentTime = range.end;
        if (!videoEl.paused) {
          videoEl.pause();
        }
        if (this.currentPlayback.autoplay) {
          void this.persistVideoPlayback({ ...this.currentPlayback, autoplay: false });
        }
      }
    }

    this.updateVideoProgress();
  }

  private syncVideoToPlaybackRange(videoEl: HTMLVideoElement): void {
    if (!Number.isFinite(videoEl.duration) || videoEl.duration <= 0) {
      return;
    }

    const range = this.getCurrentVideoRange(videoEl);
    videoEl.currentTime = clamp(videoEl.currentTime, range.start, range.end);
    if (videoEl.currentTime === 0 && range.start > 0) {
      videoEl.currentTime = range.start;
    }
  }

  private updateVideoProgress(): void {
    const videoEl = this.getCurrentVideoElement();
    if (!videoEl || !this.videoProgressEl || !Number.isFinite(videoEl.duration) || videoEl.duration <= 0) {
      if (this.videoProgressEl) {
        this.videoProgressEl.setCssProps({
          "--og-video-progress": "0",
          "--og-video-range-start": "0",
          "--og-video-range-end": "1",
        });
        this.videoProgressEl.setAttribute("aria-valuenow", "0");
        this.videoProgressEl.setAttribute("aria-valuetext", "00:00");
      }
      return;
    }

    const range = this.getCurrentVideoRange(videoEl);
    const progress = Math.round((videoEl.currentTime / videoEl.duration) * 1000);
    this.videoProgressEl.setCssProps({
      "--og-video-progress": String(progress / 1000),
      "--og-video-range-start": String(videoTimeToProgress(range.start, videoEl.duration)),
      "--og-video-range-end": String(videoTimeToProgress(range.end, videoEl.duration)),
    });
    this.videoProgressEl.setAttribute("aria-valuenow", String(progress));
    this.videoProgressEl.setAttribute("aria-valuetext", formatVideoProgressTime(videoEl.currentTime));
  }

  private getCurrentVideoRange(videoEl: HTMLVideoElement): VideoTimeRange {
    return normalizeVideoTimeRange(videoEl.duration, this.currentPlayback.start, this.currentPlayback.end);
  }

  private updateVideoControls(): void {
    const videoEl = this.getCurrentVideoElement();
    const isVideo = Boolean(videoEl);
    this.videoControlsEl?.classList.toggle("is-visible", isVideo);
    this.videoProgressEl?.classList.toggle("is-visible", isVideo);

    if (!videoEl) {
      return;
    }

    const playing = !videoEl.paused && !videoEl.ended;
    const muted = videoEl.muted;
    const loop = this.currentPlayback.loop;

    this.videoPlayButtonEl?.empty();
    this.videoMuteButtonEl?.empty();
    this.videoLoopButtonEl?.classList.toggle("is-active", loop);

    if (this.videoPlayButtonEl) {
      setIcon(this.videoPlayButtonEl, playing ? "pause" : "play");
      setTooltipLabel(this.videoPlayButtonEl, playing ? "pause" : "play");
    }

    if (this.videoMuteButtonEl) {
      setIcon(this.videoMuteButtonEl, muted ? "volume-2" : "volume-x");
      setTooltipLabel(this.videoMuteButtonEl, muted ? "sound on" : "sound off");
    }

    if (this.videoLoopButtonEl) {
      setIcon(this.videoLoopButtonEl, "infinity");
      setTooltipLabel(this.videoLoopButtonEl, loop ? "loop on" : "loop off");
    }

    this.updateVideoProgress();
  }

  private getCurrentVideoElement(): HTMLVideoElement | null {
    return this.mediaEl?.instanceOf(HTMLVideoElement) ? this.mediaEl : null;
  }

  private pauseCurrentVideo(): void {
    if (this.mediaEl?.instanceOf(HTMLVideoElement)) {
      this.mediaEl.pause();
    }
  }

  private setButtonLabel(button: HTMLButtonElement, label: string): void {
    setButtonLabel(button, label);
    this.setAccessibleTooltip(button, label);
  }

  private setAccessibleTooltip(element: HTMLElement, label: string): void {
    // Timers resolve the window on each call, so a gallery moved to a popout keeps working.
    const timers = {
      setTimeout: (callback: () => void, delay: number) => this.win.setTimeout(callback, delay),
      clearTimeout: (timeoutId: number) => this.win.clearTimeout(timeoutId),
    };
    const tooltip = registerAutoHidingTooltip(element, label, timers, (targetEl, tooltipLabel) => {
      setTooltip(targetEl, tooltipLabel, { classes: [AUTO_HIDING_TOOLTIP_CLASS] });
    });
    this.register(() => tooltip.destroy());
  }
}

function createArrowButton(label: string, direction: "left" | "right"): HTMLButtonElement {
  const button = createEl("button", {
    cls: `og-gallery__arrow og-gallery__arrow--${direction === "left" ? "previous" : "next"}`,
    attr: { type: "button" },
  });
  setButtonLabel(button, label);

  for (let index = 0; index < 3; index += 1) {
    const iconEl = createSpan({ cls: "og-gallery__arrow-icon" });
    setIcon(iconEl, direction === "left" ? "chevron-left" : "chevron-right");
    button.appendChild(iconEl);
  }

  return button;
}

function setButtonLabel(button: HTMLButtonElement, label: string): void {
  setTooltipLabel(button, label);
}

/** Unit vector of a W/A/S/D direction in screen axes. */
function cropKeyboardDirection(direction: GalleryCropKeyboardDirection): { x: number; y: number } {
  switch (direction) {
    case "up":
      return { x: 0, y: -1 };
    case "left":
      return { x: -1, y: 0 };
    case "down":
      return { x: 0, y: 1 };
    case "right":
      return { x: 1, y: 0 };
  }
}

/**
 * Element an event started on. `targetNode` and `instanceOf` also work for
 * nodes of Obsidian popout windows, where `instanceof` against the classes of
 * the main window is always false. SVG icons inside buttons count as elements.
 */
function eventElement(event: UIEvent): Element | null {
  const node = event.targetNode;
  return node?.instanceOf(Element) ? node : null;
}

function isViewportControlTarget(event: UIEvent): boolean {
  return Boolean(eventElement(event)?.closest(
    "button, .og-gallery__overlay-controls, .og-gallery__nav, .og-gallery__resize-handle",
  ));
}

function createReadingProbe(): HTMLElement {
  const scopeEl = createDiv({ cls: "og-gallery__caption-probe-reading markdown-preview-view markdown-rendered" });

  const paragraphEl = createEl("p", { cls: "og-gallery__caption-probe-line" });
  scopeEl.appendChild(paragraphEl);

  const listEl = createEl("ul", { cls: "contains-task-list" });
  const itemEl = createEl("li", { cls: "task-list-item" });
  itemEl.appendChild(createProbeCheckbox());
  listEl.appendChild(itemEl);
  scopeEl.appendChild(listEl);

  return scopeEl;
}

function createLivePreviewProbe(): HTMLElement {
  const scopeEl = createDiv({ cls: "og-gallery__caption-probe-live markdown-source-view mod-cm6 is-live-preview" });

  const editorEl = createDiv({ cls: "cm-editor" });
  const scrollerEl = createDiv({ cls: "cm-scroller" });
  const contentContainerEl = createDiv({ cls: "cm-contentContainer" });
  const contentEl = createDiv({ cls: "cm-content" });

  const lineEl = createDiv({ cls: "og-gallery__caption-probe-line cm-line" });

  const taskLineEl = createDiv({ cls: "cm-line HyperMD-list-line HyperMD-list-line-1 HyperMD-task-line" });
  const labelEl = createEl("label", { cls: "task-list-label" });
  labelEl.appendChild(createProbeCheckbox());
  taskLineEl.appendChild(labelEl);

  contentEl.append(lineEl, taskLineEl);
  contentContainerEl.appendChild(contentEl);
  scrollerEl.appendChild(contentContainerEl);
  editorEl.appendChild(scrollerEl);
  scopeEl.appendChild(editorEl);

  return scopeEl;
}

function createProbeCheckbox(): HTMLInputElement {
  const checkboxEl = createEl("input", { cls: "task-list-item-checkbox", attr: { type: "checkbox" } });
  checkboxEl.tabIndex = -1;
  checkboxEl.disabled = true;
  return checkboxEl;
}

function createMessage(message: string): HTMLElement {
  const messageEl = createDiv({ cls: "og-gallery__message", text: message });
  return messageEl;
}

function appendEmphasisLine(containerEl: HTMLElement, text: string): void {
  const lineEl = createDiv();
  const emphasisEl = createEl("em", { text });
  lineEl.appendChild(emphasisEl);
  containerEl.appendChild(lineEl);
}

function readEditableText(contentEl: HTMLElement): string {
  return contentEl.innerText.replace(/\n$/, "");
}

function placeCaretAtEnd(contentEl: HTMLElement): void {
  // A popout window keeps its own selection, so use the window of the caption.
  const selection = contentEl.win.getSelection();
  if (!selection) {
    return;
  }

  const range = contentEl.doc.createRange();
  range.selectNodeContents(contentEl);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function buildVideoPreviewSrc(resourcePath: string): string {
  return resourcePath.includes("#") ? resourcePath : `${resourcePath}#t=0.001`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
