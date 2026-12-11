// Documentation: [[documentation/phase-3-top-navigation]]

export const NAV_DOT_SIZE = 6;
export const NAV_DOT_GAP = 3;
export const NAV_THUMB_WIDTH = 15;
export const NAV_DOT_ITEM_LIMIT = 10;

export type PlainNavigationLayout = "dots" | "rail";
export type TopNavigationLayout = PlainNavigationLayout | "preview" | "counter";
export type TopNavigationConfig = "plain" | "preview" | "counter";

export function chooseTopNavigationLayout(
  navigation: TopNavigationConfig,
  itemCount: number,
  availableWidth: number,
): TopNavigationLayout {
  if (navigation === "preview" || navigation === "counter") {
    return navigation;
  }

  return choosePlainNavigationLayout(itemCount, availableWidth);
}

/** Text of the counter navigation: the one-based current position and the item count, `11/18`. */
export function formatNavigationCounter(currentIndex: number, itemCount: number): string {
  return `${currentIndex + 1}/${itemCount}`;
}

export function choosePlainNavigationLayout(itemCount: number, availableWidth: number): PlainNavigationLayout {
  if (itemCount <= 1) {
    return "dots";
  }

  if (itemCount > NAV_DOT_ITEM_LIMIT) {
    return "rail";
  }

  if (availableWidth <= 0) {
    return "rail";
  }

  const requiredWidth = NAV_THUMB_WIDTH + (itemCount - 1) * NAV_DOT_SIZE + (itemCount - 1) * NAV_DOT_GAP;
  return requiredWidth <= availableWidth ? "dots" : "rail";
}

export function navigationPointerToIndex(itemCount: number, offsetX: number, railWidth: number): number {
  if (itemCount <= 1 || railWidth <= 0) {
    return 0;
  }

  const clampedOffset = Math.min(Math.max(offsetX, 0), railWidth);
  const progress = clampedOffset / railWidth;
  return Math.round(progress * (itemCount - 1));
}

/**
 * `scrollLeft` that shows an item of a horizontal strip while moving the strip
 * as little as possible. Unlike `scrollIntoView()` it never scrolls the note
 * around the gallery.
 */
export function nearestStripScroll(scroll: number, viewSize: number, itemStart: number, itemSize: number): number {
  const itemEnd = itemStart + itemSize;
  if (itemStart < scroll || itemSize > viewSize) {
    return itemStart;
  }

  if (itemEnd > scroll + viewSize) {
    return itemEnd - viewSize;
  }

  return scroll;
}
