import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExtractedTextOverlay } from "@/components/editor/ExtractedTextOverlay";
import { PropertiesPanel } from "@/components/properties/PropertiesPanel";
import { useEditorStore } from "@/stores/editorStore";

describe("In-place Word-like inline PDF text editing", () => {
  beforeEach(() => {
    useEditorStore.getState().reset();
    useEditorStore.setState({
      documentId: "doc-inline",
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
      elements: {
        para1: {
          id: "para1",
          page_id: "p1",
          page_number: 1,
          element_type: "text",
          source_type: "original",
          content: "Software Engineer with backend experience.",
          bbox: [50, 100, 450, 130],
          original_metadata: {
            content: "Software Engineer with backend experience.",
            bbox: [50, 100, 450, 130],
            redact_rects: [[50, 100, 450, 114], [50, 116, 300, 130]],
          },
          properties: {
            font_family: "Helvetica",
            font_size: 11,
            color: "#111827",
            bold: false,
            italic: false,
            align: "left",
            line_spacing: 1.2,
          },
          z_index: 1,
          editable: true,
        },
      },
    });
  });

  it("activates direct contenteditable inline editing on first click and scales across zoom levels", () => {
    const scale = 1.25;
    const store = useEditorStore.getState();

    const { rerender } = render(
      <ExtractedTextOverlay
        elements={Object.values(store.elements)}
        pageHeight={842}
        scale={scale}
        selectedElementId={null}
        editingElementId={null}
        editingClickPoint={null}
        onSelectElement={(id, opts) => {
          useEditorStore.getState().selectElement(id, opts);
          useEditorStore
            .getState()
            .setEditingElement(
              id,
              opts?.clientX !== undefined && opts?.clientY !== undefined
                ? { x: opts.clientX, y: opts.clientY }
                : null
            );
        }}
        onLiveParagraphChange={store.updateLiveParagraph}
        onCommitParagraphEdit={store.commitParagraphEdit}
        onCancelEdit={store.cancelParagraphEdit}
      />
    );

    // Click directly on the paragraph in the PDF preview
    const hitTarget = screen.getByTitle("Click to edit paragraph");
    fireEvent.click(hitTarget, { clientX: 120, clientY: 135 });

    const nextState = useEditorStore.getState();
    expect(nextState.editingElementId).toBe("para1");

    rerender(
      <ExtractedTextOverlay
        elements={Object.values(nextState.elements)}
        pageHeight={842}
        scale={scale}
        selectedElementId={nextState.selectedElementId}
        editingElementId={nextState.editingElementId}
        editingClickPoint={nextState.editingClickPoint}
        onSelectElement={vi.fn()}
        onLiveParagraphChange={nextState.updateLiveParagraph}
        onCommitParagraphEdit={nextState.commitParagraphEdit}
        onCancelEdit={nextState.cancelParagraphEdit}
      />
    );

    const inlineEditor = screen.getByRole("textbox", { name: "Edit paragraph inline" });
    expect(inlineEditor).toHaveAttribute("contenteditable", "true");
    expect(inlineEditor.className).toContain("z-40");
    // Verify zoom synchronization (50 * 1.25 = 62.5px, width 400 * 1.25 + 4 = 504px)
    expect(inlineEditor.style.left).toBe("62.5px");
    expect(inlineEditor.style.width).toBe("504px");
    expect(inlineEditor.style.fontSize).toBe("13.75px");

    // Simulate typing directly inside the contenteditable editor
    inlineEditor.textContent = "Senior Software Engineer with AI and backend experience.";
    fireEvent.input(inlineEditor);
    expect(useEditorStore.getState().elements["para1"].content).toBe(
      "Senior Software Engineer with AI and backend experience."
    );
    expect(useEditorStore.getState().isDirty).toBe(true);

    // Clicking outside commits an undoable command
    fireEvent.blur(inlineEditor);
    expect(useEditorStore.getState().editingElementId).toBeNull();
    expect(useEditorStore.getState().undoStack).toHaveLength(1);
  });

  it("reverts inline edits cleanly when Escape is pressed", () => {
    const store = useEditorStore.getState();
    store.setEditingElement("para1");

    render(
      <ExtractedTextOverlay
        elements={Object.values(useEditorStore.getState().elements)}
        pageHeight={842}
        scale={1.0}
        selectedElementId="para1"
        editingElementId="para1"
        editingClickPoint={null}
        onSelectElement={vi.fn()}
        onLiveParagraphChange={store.updateLiveParagraph}
        onCommitParagraphEdit={store.commitParagraphEdit}
        onCancelEdit={store.cancelParagraphEdit}
      />
    );

    const inlineEditor = screen.getByRole("textbox", { name: "Edit paragraph inline" });
    inlineEditor.textContent = "Temporary accidental change";
    fireEvent.input(inlineEditor);
    expect(useEditorStore.getState().elements["para1"].content).toBe("Temporary accidental change");

    fireEvent.keyDown(inlineEditor, { key: "Escape" });
    expect(useEditorStore.getState().editingElementId).toBeNull();
    expect(useEditorStore.getState().elements["para1"].content).toBe(
      "Software Engineer with backend experience."
    );
  });

  it("does not render a Replacement Text textarea inside PropertiesPanel", () => {
    const para = useEditorStore.getState().elements["para1"];
    render(
      <PropertiesPanel
        element={para}
        onChange={vi.fn()}
        onDelete={vi.fn()}
        onDuplicate={vi.fn()}
        onBringForward={vi.fn()}
        onSendBackward={vi.fn()}
      />
    );

    expect(screen.queryByLabelText(/Replacement Text/i)).not.toBeInTheDocument();
    expect(screen.getByText(/In-Place Editing Active/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Bold")).toBeInTheDocument();
    expect(screen.getByLabelText("Underline")).toBeInTheDocument();
    expect(screen.getByLabelText("Justify")).toBeInTheDocument();
  });
});
