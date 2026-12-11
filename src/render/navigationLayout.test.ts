import { describe, expect, it } from "vitest";
import {
  choosePlainNavigationLayout,
  chooseTopNavigationLayout,
  formatNavigationCounter,
  navigationPointerToIndex,
  nearestStripScroll,
  NAV_DOT_GAP,
  NAV_DOT_ITEM_LIMIT,
  NAV_DOT_SIZE,
  NAV_THUMB_WIDTH,
} from "./navigationLayout";

describe("choosePlainNavigationLayout", () => {
  it("uses dots when every marker fits with the minimum gap", () => {
    const width = NAV_THUMB_WIDTH + 7 * NAV_DOT_SIZE + 7 * NAV_DOT_GAP;
    expect(choosePlainNavigationLayout(8, width)).toBe("dots");
  });

  it("uses the rail before dots can overlap or shrink", () => {
    const width = NAV_THUMB_WIDTH + 7 * NAV_DOT_SIZE + 7 * NAV_DOT_GAP - 1;
    expect(choosePlainNavigationLayout(8, width)).toBe("rail");
  });

  it("uses the rail when there are more than ten items", () => {
    const veryWideContainer = 1000;
    expect(choosePlainNavigationLayout(NAV_DOT_ITEM_LIMIT + 1, veryWideContainer)).toBe("rail");
  });

  it("keeps a single item as a dot layout", () => {
    expect(choosePlainNavigationLayout(1, 0)).toBe("dots");
  });
});

describe("chooseTopNavigationLayout", () => {
  it("keeps preview navigation in thumbnail mode", () => {
    expect(chooseTopNavigationLayout("preview", 24, 0)).toBe("preview");
  });

  it("delegates plain navigation to dots or rail", () => {
    expect(chooseTopNavigationLayout("plain", NAV_DOT_ITEM_LIMIT + 1, 1000)).toBe("rail");
  });

  it("keeps counter navigation as a counter for any item count and width", () => {
    expect(chooseTopNavigationLayout("counter", 2, 1000)).toBe("counter");
    expect(chooseTopNavigationLayout("counter", NAV_DOT_ITEM_LIMIT + 1, 0)).toBe("counter");
  });
});

describe("formatNavigationCounter", () => {
  it("shows the one-based current position and the item count", () => {
    expect(formatNavigationCounter(10, 18)).toBe("11/18");
  });

  it("shows the first and the last item of a gallery", () => {
    expect(formatNavigationCounter(0, 18)).toBe("1/18");
    expect(formatNavigationCounter(17, 18)).toBe("18/18");
    expect(formatNavigationCounter(0, 1)).toBe("1/1");
  });
});

describe("navigationPointerToIndex", () => {
  it("maps the rail midpoint to the nearest item index", () => {
    expect(navigationPointerToIndex(5, 50, 100)).toBe(2);
  });

  it("clamps pointer positions outside the rail", () => {
    expect(navigationPointerToIndex(5, -20, 100)).toBe(0);
    expect(navigationPointerToIndex(5, 140, 100)).toBe(4);
  });

  it("keeps empty and single-item rails at the first index", () => {
    expect(navigationPointerToIndex(0, 50, 100)).toBe(0);
    expect(navigationPointerToIndex(1, 50, 100)).toBe(0);
  });
});

describe("nearestStripScroll", () => {
  // A strip 100 px wide, scrolled to 40: items from 40 to 140 are visible.
  it("leaves the strip alone when the item is already visible", () => {
    expect(nearestStripScroll(40, 100, 60, 30)).toBe(40);
  });

  it("scrolls back just enough to show an item cut off on the left", () => {
    expect(nearestStripScroll(40, 100, 20, 30)).toBe(20);
  });

  it("scrolls forward just enough to show an item cut off on the right", () => {
    expect(nearestStripScroll(40, 100, 130, 30)).toBe(60);
  });

  it("aligns an item wider than the strip to its start", () => {
    expect(nearestStripScroll(40, 100, 200, 150)).toBe(200);
  });
});
