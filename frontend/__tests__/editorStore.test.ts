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
});
