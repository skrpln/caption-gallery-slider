// Documentation: [[documentation/phase-2-captions]]

import { App, Component, Keymap, MarkdownRenderer } from "obsidian";

/**
 * Hover source of caption links. Obsidian reports links of rendered Markdown,
 * in reading view and inside Live Preview alike, as "preview", so caption
 * links follow the vault's Page preview setting for reading view, the way the
 * note around the gallery does.
 */
const CAPTION_HOVER_SOURCE = "preview";

export async function renderCaptionMarkdown(
  app: App,
  markdown: string,
  containerEl: HTMLElement,
  sourcePath: string,
  component: Component,
): Promise<void> {
  containerEl.classList.add("markdown-preview-view", "markdown-rendered");
  await MarkdownRenderer.render(app, markdown, containerEl, sourcePath, component);

  containerEl.querySelectorAll<HTMLElement>("a.internal-link").forEach((linkEl) => {
    component.registerDomEvent(linkEl, "click", (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();

      const linktext = linkEl.getAttribute("href") ?? linkEl.getAttribute("data-href");
      if (linktext) {
        void app.workspace.openLinkText(linktext, sourcePath, Keymap.isModEvent(event));
      }
    });

    component.registerDomEvent(linkEl, "mouseover", (event: MouseEvent) => {
      event.preventDefault();

      const linktext = linkEl.getAttribute("href") ?? linkEl.getAttribute("data-href");
      if (!linktext) {
        return;
      }

      app.workspace.trigger("hover-link", {
        event,
        source: CAPTION_HOVER_SOURCE,
        hoverParent: component,
        targetEl: event.currentTarget,
        linktext,
        sourcePath,
      });
    });
  });
}
