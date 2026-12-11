// Documentation: [[documentation/gallery-position]]

/** The slide a gallery was left on: the media path first, the index as a fallback. */
export interface GalleryPosition {
  path: string;
  index: number;
}

/** Key-value storage for positions: Obsidian's per-vault localStorage, or memory. */
export interface GalleryPositionStorage {
  load(key: string): unknown;
  save(key: string, value: unknown): void;
}

export interface GalleryPositionStore {
  load(galleryId: string): GalleryPosition | null;
  save(galleryId: string, position: GalleryPosition): void;
}

export const GALLERY_POSITION_KEY_PREFIX = "caption-gallery-slider:position:";

/** Keeps one position per `gallery_id`, so every note that shows the gallery reopens it on the same slide. */
export function createGalleryPositionStore(storage: GalleryPositionStorage): GalleryPositionStore {
  return {
    load: (galleryId) => parseGalleryPosition(storage.load(GALLERY_POSITION_KEY_PREFIX + galleryId)),
    save: (galleryId, position) => {
      storage.save(GALLERY_POSITION_KEY_PREFIX + galleryId, { path: position.path, index: position.index });
    },
  };
}

/** Storage that lasts until Obsidian closes; used where `App.loadLocalStorage` is missing (before 1.8.7). */
export function createMemoryPositionStorage(): GalleryPositionStorage {
  const values = new Map<string, unknown>();
  return {
    load: (key) => values.get(key) ?? null,
    save: (key, value) => {
      values.set(key, value);
    },
  };
}

export function parseGalleryPosition(value: unknown): GalleryPosition | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const { path, index } = value as Record<string, unknown>;
  if (typeof path !== "string" || typeof index !== "number" || !Number.isInteger(index) || index < 0) {
    return null;
  }

  return { path, index };
}

/**
 * Index to open a gallery on. The saved media path wins, so the gallery
 * reopens on the same file after media was added, removed, or re-sorted; a
 * missing file falls back to the saved index, kept inside the media set.
 */
export function restoreGalleryIndex(paths: readonly string[], saved: GalleryPosition | null): number {
  if (!saved || paths.length === 0) {
    return 0;
  }

  const pathIndex = paths.indexOf(saved.path);
  if (pathIndex >= 0) {
    return pathIndex;
  }

  return Math.min(saved.index, paths.length - 1);
}
