// Documentation: [[documentation/architecture]], [[documentation/widget-size-controls]], [[documentation/keyboard-navigation-backlog]], [[documentation/crop-controls]], [[documentation/popout-windows]], [[documentation/gallery-position]]

import { Notice, Plugin, requireApiVersion, type App, type Editor, type MarkdownPostProcessorContext, type MarkdownSectionInformation } from "obsidian";
import { createObsidianVaultAdapter, getObsidianResourcePath } from "./media/obsidianVaultAdapter";
import { resolveGalleryMedia } from "./media/mediaResolver";
import { parseGalleryBlock } from "./parser/galleryBlockParser";
import { updateGallerySizeOption, type GallerySizeOption } from "./parser/galleryBlockEditor";
import { GalleryRenderer } from "./render/GalleryRenderer";
import { renderCaptionMarkdown } from "./captions/captionMarkdownRenderer";
import { ObsidianCaptionService } from "./captions/obsidianCaptionService";
import { ObsidianGallerySettingTab } from "./settings/ObsidianGallerySettingTab";
import { DEFAULT_SETTINGS, type ObsidianGallerySettings } from "./settings/settings";
import {
  createGalleryPositionStore,
  createMemoryPositionStorage,
  restoreGalleryIndex,
  type GalleryPositionStore,
} from "./state/galleryPosition";
import {
  getGalleryCropKeyboardDirection,
  getGalleryCropZoomDirection,
  getGalleryKeyboardDirection,
  type GalleryKeyboardTarget,
} from "./render/keyboardNavigation";

export default class ObsidianGalleryPlugin extends Plugin {
  settings: ObsidianGallerySettings = DEFAULT_SETTINGS;
  private activeGallery: GalleryKeyboardTarget | null = null;
  /** Documents that already carry the gallery keydown listener; each popout window has its own. */
  private readonly keyboardDocuments = new WeakSet<Document>();
  private handleGalleryKeydown: ((event: KeyboardEvent) => void) | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new ObsidianGallerySettingTab(this.app, this));
    this.registerGalleryKeyboardNavigation();
    const captionService = new ObsidianCaptionService(this.app, () => this.settings.gallerySaveDir);
    const positions = this.createPositionStore();

    this.registerMarkdownCodeBlockProcessor("gallery", (source, el, ctx) => {
      let currentSource = source;
      const parseResult = parseGalleryBlock(currentSource);
      if (!parseResult.ok) {
        renderInlineMessage(el, parseResult.errors);
        return;
      }

      const vault = createObsidianVaultAdapter(this.app.vault);
      const mediaResult = resolveGalleryMedia(parseResult.config, vault);
      if (!mediaResult.ok) {
        renderInlineMessage(el, mediaResult.errors);
        return;
      }

      el.empty();
      const { galleryId } = parseResult.config;
      const savedPosition = this.settings.rememberSlide ? positions.load(galleryId) : null;
      const renderer = new GalleryRenderer(el, {
        config: parseResult.config,
        items: mediaResult.items,
        initialIndex: restoreGalleryIndex(mediaResult.items.map((item) => item.path), savedPosition),
        onItemShown: (item, index) => {
          if (this.settings.rememberSlide) {
            positions.save(galleryId, { path: item.path, index });
          }
        },
        getResourcePath: (path) => getObsidianResourcePath(this.app.vault, path),
        getCaption: (item) => captionService.readCaption(parseResult.config, item),
        saveCaption: (item, body) => captionService.saveCaption(parseResult.config, item, body),
        rotateCaption: (item, rotation) => captionService.rotateCaption(parseResult.config, item, rotation),
        saveCrop: (item, crop) => captionService.saveCrop(parseResult.config, item, crop),
        saveVideoPlayback: (item, playback) => captionService.saveVideoPlayback(parseResult.config, item, playback),
        openCaption: (item, newLeaf) => captionService.openCaption(parseResult.config, item, newLeaf),
        saveSizeOption: async (option, value) => {
          try {
            currentSource = await updateGalleryBlockSizeOption(this.app, ctx, el, currentSource, option, value);
          } catch {
            new Notice("Caption Gallery Slider: cannot update gallery size in the note.");
          }
        },
        renderCaptionMarkdown: (markdown, containerEl, sourcePath, component) =>
          renderCaptionMarkdown(this.app, markdown, containerEl, sourcePath, component),
        activateKeyboardTarget: (target) => {
          this.activeGallery = target;
          this.listenForGalleryKeys(el.doc);
        },
        reportError: (message, error) => {
          console.error(`Caption Gallery Slider: ${message}`, error);
          new Notice(`Caption Gallery Slider: ${message}`);
        },
      });

      ctx.addChild(renderer);
    });
  }

  async loadSettings(): Promise<void> {
    const storedSettings = (await this.loadData()) as Partial<ObsidianGallerySettings> | null;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(storedSettings ?? {}),
    };
  }

  /** Open slides are kept per vault in this device's localStorage; Obsidian before 1.8.7 keeps them until it closes. */
  private createPositionStore(): GalleryPositionStore {
    const app = this.app;
    if (requireApiVersion("1.8.7")) {
      return createGalleryPositionStore({
        load: (key) => {
          const value: unknown = app.loadLocalStorage(key);
          return value;
        },
        save: (key, value) => app.saveLocalStorage(key, value),
      });
    }

    return createGalleryPositionStore(createMemoryPositionStorage());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private registerGalleryKeyboardNavigation(): void {
    this.handleGalleryKeydown = (event: KeyboardEvent) => {
      const target = this.activeGallery;
      if (!target) {
        return;
      }

      if (!target.canHandleKeyboard()) {
        this.activeGallery = null;
        return;
      }

      const textEditingActive = isTextEditingEvent(event);
      const direction = getGalleryKeyboardDirection(event, {
        inputActive: true,
        pointerInside: false,
        fullscreen: false,
      }, textEditingActive);
      if (!direction) {
        const cropZoomDirection = getGalleryCropZoomDirection(event, {
          inputActive: true,
          pointerInside: false,
          fullscreen: false,
        }, textEditingActive);
        if (cropZoomDirection && target.zoomCropFromKeyboard?.(cropZoomDirection)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }

        const cropDirection = getGalleryCropKeyboardDirection(event, {
          inputActive: true,
          pointerInside: false,
          fullscreen: false,
        }, textEditingActive);
        if (!cropDirection || !target.panCropFromKeyboard?.(cropDirection)) {
          return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation();
      if (direction === "previous") {
        target.previousFromKeyboard();
      } else {
        target.nextFromKeyboard();
      }
    };

  }

  /**
   * Adds the capture keydown listener to the document of a gallery when the
   * gallery becomes active. A gallery in a popout window lives in that
   * window's document, which never sees keys pressed in the main window.
   */
  private listenForGalleryKeys(doc: Document): void {
    if (!this.handleGalleryKeydown || this.keyboardDocuments.has(doc)) {
      return;
    }

    this.keyboardDocuments.add(doc);
    this.registerDomEvent(doc, "keydown", this.handleGalleryKeydown, true);
  }
}

function isTextEditingEvent(event: KeyboardEvent): boolean {
  const node = event.targetNode;
  if (!node?.instanceOf(Element)) {
    return false;
  }

  if (node.closest("input, textarea, select, .og-gallery__caption.is-editing .og-gallery__caption-content")) {
    return true;
  }

  // A page preview over a fullscreen gallery can hold an editor; its keys are text input.
  // The note editor around a Live Preview gallery is left out: a click on the gallery
  // can leave the focus there.
  return node.instanceOf(HTMLElement) && node.isContentEditable && Boolean(node.closest(".hover-popover"));
}

function renderInlineMessage(containerEl: HTMLElement, messages: string[]): void {
  containerEl.empty();

  const root = containerEl.createDiv({ cls: "og-gallery" });
  root.createDiv({ cls: "og-gallery__message", text: messages.join(" ") });
}

async function updateGalleryBlockSizeOption(
  app: App,
  ctx: MarkdownPostProcessorContext,
  el: HTMLElement,
  source: string,
  option: GallerySizeOption,
  value: number,
): Promise<string> {
  const nextSource = updateGallerySizeOption(source, option, value);
  if (nextSource === source) {
    return source;
  }

  const sectionInfo = ctx.getSectionInfo(el);
  if (!sectionInfo) {
    throw new Error("Cannot locate gallery code block.");
  }

  const activeEditor = app.workspace.activeEditor;
  if (activeEditor?.file?.path === ctx.sourcePath && activeEditor.editor) {
    replaceEditorGallerySource(activeEditor.editor, sectionInfo, nextSource);
    return nextSource;
  }

  const file = app.vault.getFileByPath(ctx.sourcePath);
  if (!file) {
    throw new Error("Cannot locate gallery source note.");
  }

  await app.vault.process(file, (content) => replaceVaultGallerySource(content, sectionInfo, nextSource));
  return nextSource;
}

function replaceEditorGallerySource(
  editor: Editor,
  sectionInfo: MarkdownSectionInformation,
  nextSource: string,
): void {
  const startLine = editor.getLine(sectionInfo.lineStart);
  const endLine = editor.getLine(sectionInfo.lineEnd);

  if (isGalleryFenceStart(startLine) && isFenceEnd(endLine)) {
    editor.replaceRange(ensureFinalLineEnding(nextSource), {
      line: sectionInfo.lineStart + 1,
      ch: 0,
    }, {
      line: sectionInfo.lineEnd,
      ch: 0,
    }, "caption-gallery-slider-resize");
    return;
  }

  editor.replaceRange(nextSource, {
    line: sectionInfo.lineStart,
    ch: 0,
  }, {
    line: sectionInfo.lineEnd,
    ch: endLine.length,
  }, "caption-gallery-slider-resize");
}

function replaceVaultGallerySource(
  content: string,
  sectionInfo: MarkdownSectionInformation,
  nextSource: string,
): string {
  const lineEnding = content.includes("\r\n") ? "\r\n" : "\n";
  const hadFinalLineEnding = /\r?\n$/.test(content);
  const lines = content.split(/\r?\n/);
  if (hadFinalLineEnding) {
    lines.pop();
  }

  const startLine = lines[sectionInfo.lineStart] ?? "";
  const endLine = lines[sectionInfo.lineEnd] ?? "";
  const nextLines = splitSourceLines(nextSource);

  if (isGalleryFenceStart(startLine) && isFenceEnd(endLine)) {
    lines.splice(sectionInfo.lineStart + 1, sectionInfo.lineEnd - sectionInfo.lineStart - 1, ...nextLines);
  } else {
    lines.splice(sectionInfo.lineStart, sectionInfo.lineEnd - sectionInfo.lineStart + 1, ...nextLines);
  }

  const joined = lines.join(lineEnding);
  return hadFinalLineEnding ? `${joined}${lineEnding}` : joined;
}

function splitSourceLines(source: string): string[] {
  const lines = source.split(/\r?\n/);
  if (/\r?\n$/.test(source)) {
    lines.pop();
  }
  return lines;
}

function ensureFinalLineEnding(source: string): string {
  return /\r?\n$/.test(source) ? source : `${source}\n`;
}

function isGalleryFenceStart(line: string): boolean {
  return /^\s*`{3,}\s*gallery\b/.test(line);
}

function isFenceEnd(line: string): boolean {
  return /^\s*`{3,}\s*$/.test(line);
}
