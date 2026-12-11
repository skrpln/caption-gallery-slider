import { describe, expect, it } from "vitest";
import {
  CAPTION_FOLDER_SETTING,
  DEFAULT_SETTINGS,
  REMEMBER_SLIDE_SETTING,
  captionFolderSettingDefinition,
  rememberSlideSettingDefinition,
  isGallerySaveDirConfigured,
  normalizeGallerySaveDir,
} from "./settings";

describe("normalizeGallerySaveDir", () => {
  it("keeps the setting empty until the user chooses a folder", () => {
    expect(DEFAULT_SETTINGS.gallerySaveDir).toBe("");
    expect(normalizeGallerySaveDir("   ")).toBe("");
    expect(isGallerySaveDirConfigured("   ")).toBe(false);
  });

  it("normalizes slashes without changing folder names", () => {
    expect(normalizeGallerySaveDir("\\Captions//Gallery/")).toBe("Captions/Gallery");
    expect(isGallerySaveDirConfigured("\\Captions//Gallery/")).toBe(true);
  });
});

describe("captionFolderSettingDefinition", () => {
  it("binds a folder control to the stored caption folder setting", () => {
    const definition = captionFolderSettingDefinition();
    if (!("control" in definition) || !definition.control) {
      throw new Error("Expected a control definition.");
    }

    expect(definition.name).toBe(CAPTION_FOLDER_SETTING.name);
    expect(definition.desc).toBe(CAPTION_FOLDER_SETTING.desc);
    expect(definition.control.type).toBe("folder");
    expect(definition.control.key).toBe("gallerySaveDir");
    expect(Object.keys(DEFAULT_SETTINGS)).toContain(definition.control.key);
  });
});

describe("rememberSlideSettingDefinition", () => {
  it("is on until the user turns it off", () => {
    expect(DEFAULT_SETTINGS.rememberSlide).toBe(true);
  });

  it("binds a toggle to the stored remember-slide setting", () => {
    const definition = rememberSlideSettingDefinition();
    if (!("control" in definition) || !definition.control) {
      throw new Error("Expected a control definition.");
    }

    expect(definition.name).toBe(REMEMBER_SLIDE_SETTING.name);
    expect(definition.desc).toBe(REMEMBER_SLIDE_SETTING.desc);
    expect(definition.control.type).toBe("toggle");
    expect(definition.control.key).toBe("rememberSlide");
    expect(Object.keys(DEFAULT_SETTINGS)).toContain(definition.control.key);
  });
});
