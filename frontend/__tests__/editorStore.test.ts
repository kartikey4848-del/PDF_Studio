import { beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/stores/editorStore";

describe("editorStore undo/redo and copy/paste", () => {
  beforeEach(() => {
    useEditorStore.getState().reset();
    useEditorStore.setState({
      documentId: "doc-1",
      pages: [
        {
          id: "p1",
          page_number: 1,
          width: 595,
          height: 842,
          rotation: 0,
          is_scanned: false,
          elements: [],
        },
      ],
    });
  });

  it("supports adding text, updating, undoing, redoing, and copy/pasting", () => {
    const store = useEditorStore.getState();
    const id = store.addNewText(1, "Hello World");

    let curr = useEditorStore.getState();
    expect(curr.elements[id].content).toBe("Hello World");
    expect(curr.undoStack.length).toBe(1);
    expect(curr.isDirty).toBe(true);

    // Update text
    curr.executeCommand("UPDATE_TEXT", id, {
      ...curr.elements[id],
      content: "Updated World",
    });
    expect(useEditorStore.getState().elements[id].content).toBe("Updated World");

    // Undo restores "Hello World"
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().elements[id].content).toBe("Hello World");

    // Redo restores "Updated World"
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().elements[id].content).toBe("Updated World");

    // Copy & paste creates a second element
    useEditorStore.getState().selectElement(id);
    useEditorStore.getState().copySelected();
    useEditorStore.getState().pasteClipboard(1);
    const activeElements = Object.values(useEditorStore.getState().elements).filter(
      (e) => !e.is_deleted
    );
    expect(activeElements.length).toBe(2);
  });

  it("supports range selection and merging multiple lines into one paragraph", () => {
    useEditorStore.setState({
      elements: {
        l1: {
          id: "l1",
          page_id: "p1",
          page_number: 1,
          element_type: "text",
          source_type: "original",
          content: "Line one of summary",
          bbox: [50, 100, 300, 114],
          original_metadata: { content: "Line one of summary", bbox: [50, 100, 300, 114] },
          properties: { font_size: 10 },
          z_index: 1,
          editable: true,
        },
        l2: {
          id: "l2",
          page_id: "p1",
          page_number: 1,
          element_type: "text",
          source_type: "original",
          content: "Line two of summary",
          bbox: [50, 116, 280, 130],
          original_metadata: { content: "Line two of summary", bbox: [50, 116, 280, 130] },
          properties: { font_size: 10 },
          z_index: 2,
          editable: true,
        },
      },
    });

    const store = useEditorStore.getState();
    store.selectElement("l1");
    store.selectElement("l2", { shift: true });
    expect(useEditorStore.getState().selectedElementIds).toEqual(["l1", "l2"]);

    const mergedId = useEditorStore.getState().mergeSelectedTextElements();
    expect(mergedId).toBe("l1");
    const merged = useEditorStore.getState().elements["l1"];
    expect(merged.content).toBe("Line one of summary Line two of summary");
    expect(merged.bbox).toEqual([50, 100, 300, 130]);
    expect(useEditorStore.getState().elements["l2"].is_deleted).toBe(true);
  });

  it("commits inline Word-like paragraph edits with undo and redo", () => {
    useEditorStore.setState({
      elements: {
        p1: {
          id: "p1",
          page_id: "p1",
          page_number: 1,
          element_type: "text",
          source_type: "original",
          content: "Original summary paragraph.",
          bbox: [50, 100, 400, 120],
          original_metadata: { content: "Original summary paragraph.", bbox: [50, 100, 400, 120] },
          properties: { font_size: 10 },
          z_index: 1,
          editable: true,
        },
      },
    });

    const store = useEditorStore.getState();
    store.setEditingElement("p1", { x: 100, y: 110 });
    expect(useEditorStore.getState().editingElementId).toBe("p1");

    const updatedRuns = [
      { text: "Updated ", bold: true, font_size: 10, color: "#000000" },
      { text: "summary paragraph.", bold: false, font_size: 10, color: "#000000" },
    ];
    useEditorStore.getState().commitParagraphEdit("p1", updatedRuns, "Updated summary paragraph.", 28);
    expect(useEditorStore.getState().editingElementId).toBeNull();
    expect(useEditorStore.getState().elements["p1"].content).toBe("Updated summary paragraph.");
    expect(useEditorStore.getState().elements["p1"].properties.runs).toEqual(updatedRuns);

    // Undo restores original content
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().elements["p1"].content).toBe("Original summary paragraph.");

    // Redo restores updated content + runs
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().elements["p1"].content).toBe("Updated summary paragraph.");
  });
});
