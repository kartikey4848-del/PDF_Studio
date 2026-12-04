import { describe, expect, it } from "vitest";
import { EditorElement } from "@/types/editor";
import {
  applyPatchToRuns,
  computePageReflow,
  normalizeRuns,
} from "@/utils/layoutEngine";

function makeTextEl(
  id: string,
  bbox: [number, number, number, number],
  content: string,
  measuredHeight?: number
): EditorElement {
  return {
    id,
    page_id: "p1",
    page_number: 1,
    element_type: "text",
    source_type: "original",
    content,
    bbox,
    original_metadata: { content, bbox },
    properties: {
      font_size: 10,
      measured_height: measuredHeight,
    },
    z_index: 1,
    editable: true,
  };
}

describe("layoutEngine", () => {
  it("preserves mixed runs when normalizing and applying style patches", () => {
    const runs = normalizeRuns("Hello World", {
      font_size: 12,
      runs: [
        { text: "Hello ", bold: true, color: "#111111" },
        { text: "World", bold: false, color: "#111111" },
      ],
    });
    expect(runs).toHaveLength(2);
    expect(runs[0].bold).toBe(true);
    expect(runs[1].bold).toBe(false);

    const underlined = applyPatchToRuns(runs, { underline: true });
    expect(underlined.every((r) => r.underline === true)).toBe(true);
    expect(underlined[0].bold).toBe(true);
  });

  it("shifts subsequent paragraphs in the same column downward when a paragraph expands", () => {
    const p1 = makeTextEl("p1", [50, 80, 500, 105], "Expanded summary...", 60);
    const p2 = makeTextEl("p2", [50, 115, 500, 130], "WORK EXPERIENCE");
    const sideDate = makeTextEl("d1", [420, 70, 540, 82], "2026");

    const reflow = computePageReflow([p1, p2, sideDate], 842);
    // p1 grew from 25pt to 60pt -> bottom at 140 + 3pt gap = 143 -> p2 shifts from 115 to 143 (+28)
    expect(reflow.shiftsById["p2"]).toBeGreaterThanOrEqual(28);
    expect(reflow.shiftsById["d1"]).toBe(0);
    expect(reflow.warnings).toHaveLength(0);
  });

  it("emits an overflow warning when shifted content exceeds page height", () => {
    const p1 = makeTextEl("p1", [50, 790, 500, 810], "Long footer", 70);
    const reflow = computePageReflow([p1], 842);
    expect(reflow.warnings.length).toBe(1);
    expect(reflow.warnings[0]).toMatch(/overflows bottom page margin/i);
  });
});
