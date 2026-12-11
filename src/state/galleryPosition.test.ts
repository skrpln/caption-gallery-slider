import { describe, expect, it } from "vitest";
import {
  GALLERY_POSITION_KEY_PREFIX,
  createGalleryPositionStore,
  createMemoryPositionStorage,
  parseGalleryPosition,
  restoreGalleryIndex,
} from "./galleryPosition";

const PATHS = ["media/a.png", "media/b.png", "media/c.mp4", "media/d.png"];

describe("restoreGalleryIndex", () => {
  it("opens on the first slide when nothing was saved", () => {
    expect(restoreGalleryIndex(PATHS, null)).toBe(0);
  });

  it("finds the saved file even when its position in the gallery changed", () => {
    const pathsWithNewFirstItem = ["media/0.png", ...PATHS];
    expect(restoreGalleryIndex(pathsWithNewFirstItem, { path: "media/c.mp4", index: 2 })).toBe(3);
  });

  it("falls back to the saved index when the saved file is gone", () => {
    expect(restoreGalleryIndex(PATHS, { path: "media/removed.png", index: 2 })).toBe(2);
  });

  it("keeps the fallback index inside a gallery that became shorter", () => {
    expect(restoreGalleryIndex(PATHS.slice(0, 2), { path: "media/removed.png", index: 3 })).toBe(1);
  });

  it("opens an empty gallery on index zero", () => {
    expect(restoreGalleryIndex([], { path: "media/a.png", index: 2 })).toBe(0);
  });
});

describe("parseGalleryPosition", () => {
  it("accepts a stored path and index", () => {
    expect(parseGalleryPosition({ path: "media/b.png", index: 1 })).toEqual({ path: "media/b.png", index: 1 });
  });

  it("rejects values that are not a saved position", () => {
    expect(parseGalleryPosition(null)).toBeNull();
    expect(parseGalleryPosition("media/b.png")).toBeNull();
    expect(parseGalleryPosition({ path: "media/b.png" })).toBeNull();
    expect(parseGalleryPosition({ path: "media/b.png", index: -1 })).toBeNull();
    expect(parseGalleryPosition({ path: "media/b.png", index: 1.5 })).toBeNull();
    expect(parseGalleryPosition({ path: 3, index: 1 })).toBeNull();
  });
});

describe("createGalleryPositionStore", () => {
  it("returns the position saved for the same gallery", () => {
    const store = createGalleryPositionStore(createMemoryPositionStorage());
    store.save("trip", { path: "media/c.mp4", index: 2 });

    expect(store.load("trip")).toEqual({ path: "media/c.mp4", index: 2 });
    expect(store.load("other")).toBeNull();
  });

  it("keeps each gallery under its own prefixed key", () => {
    const saved = new Map<string, unknown>();
    const store = createGalleryPositionStore({
      load: (key) => saved.get(key) ?? null,
      save: (key, value) => {
        saved.set(key, value);
      },
    });
    store.save("trip", { path: "media/b.png", index: 1 });

    expect([...saved.keys()]).toEqual([`${GALLERY_POSITION_KEY_PREFIX}trip`]);
  });

  it("ignores a damaged stored value", () => {
    const store = createGalleryPositionStore({ load: () => "broken", save: () => undefined });
    expect(store.load("trip")).toBeNull();
  });
});
