import { describe, expect, it } from "vitest";
import {
  clampBboxToPage,
  estimateTextOverflow,
  pdfBboxToScreenRect,
  screenRectToPdfBbox,
} from "@/utils/coordinates";

describe("coordinate conversions", () => {
  it("converts PDF bbox to screen rect and back accurately", () => {
    const bbox: [number, number, number, number] = [100, 120, 350, 150];
    const scale = 1.5;
    const screen = pdfBboxToScreenRect(bbox, scale);
    expect(screen).toEqual({
      left: 150,
      top: 180,
      width: 375,
      height: 45,
    });

    const roundTrip = screenRectToPdfBbox(screen, scale);
    expect(roundTrip).toEqual(bbox);
  });

  it("clamps bounding box within page boundaries", () => {
    const clamped = clampBboxToPage([-10, -5, 700, 900], 595, 842);
    expect(clamped).toEqual([0, 0, 595, 842]);
  });

  it("detects text overflow when replacement exceeds box width", () => {
    const narrowBox: [number, number, number, number] = [100, 100, 180, 120];
    expect(estimateTextOverflow("Short", 12, narrowBox)).toBe(false);
    expect(
      estimateTextOverflow("This is a much longer replacement sentence", 14, narrowBox)
    ).toBe(true);
  });
});
