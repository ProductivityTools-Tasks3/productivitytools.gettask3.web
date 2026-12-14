const {
  PATCH_MARKER,
  PATCH_MARKER_V1,
  patchSlateReactSource,
} = require("../../../../scripts/patch-slate-android");

describe("patch-slate-android V2 script", () => {
  const sampleUnpatched = [
    "var IS_IOS = typeof navigator !== 'undefined' && typeof window !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;",
    "var IS_ANDROID = typeof navigator !== 'undefined' && /Android/.test(navigator.userAgent);",
    "var TextString = function TextString(props) {",
    "  if (ref.current && ref.current.textContent !== textWithTrailing) {",
    "    ref.current.textContent = textWithTrailing;",
    "  }",
    "};",
    "var insertPositionHint = false;",
    "function performAction(action) {",
    "  action.run();",
    "  };",
    "function flush() {",
    "  if (!hasPendingDiffs() && !hasPendingAction()) {",
    "      applyPendingSelection();",
    "      return;",
    "    }",
    "  if (diff.diff.text) {",
    "        Editor.insertText(editor, diff.diff.text);",
    "      } else {",
    "        Editor.deleteFragment(editor);",
    "      }",
    "  IS_COMPOSING.set(editor, true);",
    "  IS_COMPOSING.set(editor, false);",
    "      flush();",
    "}",
    "if (insertPositionHint !== false && type !== 'insertText' && type !== 'insertCompositionText') {}",
    "if (Path.equals(targetRange.anchor.path, targetRange.focus.path)) {}",
    "if (!domSelection || !ReactEditor.isFocused(editor) || (_androidInputManagerR = androidInputManagerRef.current) !== null && _androidInputManagerR !== void 0 && _androidInputManagerR.hasPendingAction()) {}",
    "if (ReactEditor.isComposing(editor)) {\n  setIsComposing(false);\n  IS_COMPOSING.set(editor, false);\n}",
    "if (!ReactEditor.isComposing(editor)) {\n  setIsComposing(true);\n  IS_COMPOSING.set(editor, true);\n}",
  ].join("\n");

  it("applies all V2 hooks cleanly to unpatched slate-react source and is idempotent", () => {
    const first = patchSlateReactSource(sampleUnpatched, { isCjs: false });
    expect(first.alreadyPatched).toBe(false);
    expect(first.content.startsWith(PATCH_MARKER)).toBe(true);
    expect(first.content).toContain("editor._isFlushingPendingDiff = true;");
    expect(first.content).toContain("editor._isFlushingPendingDiff = false;");
    expect(first.content).toContain(
      "if (IS_COMPOSING.get(_editorForTextString) || (IS_ANDROID && _pDiffsForTextString && _pDiffsForTextString.length > 0)) {"
    );
    expect(first.content).toContain(
      "var _clampedOffset = Math.min(_anchorPt.offset, _effText.length);"
    );
    expect(first.content).toContain("_androidInputManagerR.hasPendingChanges()");
    expect(first.content).toContain("if (!IS_ANDROID && ReactEditor.isComposing(editor))");

    const second = patchSlateReactSource(first.content, { isCjs: false });
    expect(second.alreadyPatched).toBe(true);
    expect(second.content).toBe(first.content);
  });

  it("upgrades V1-patched slate-react source seamlessly to V2", () => {
    const v1Sample = [
      PATCH_MARKER_V1,
      "if (IS_ANDROID && IS_COMPOSING.get(_editorForTextString) && _pDiffsForTextString && _pDiffsForTextString.length > 0) {",
      "if (diff.diff.text) {\n        slate.Editor.insertText(editor, diff.diff.text);\n      } else {\n        slate.Editor.deleteFragment(editor);\n      }",
      "if (!domSelection || !ReactEditor.isFocused(editor) || (_androidInputManagerR = androidInputManagerRef.current) !== null && _androidInputManagerR !== void 0 && _androidInputManagerR.hasPendingAction()) {}",
    ].join("\n");

    const upgraded = patchSlateReactSource(v1Sample, { isCjs: true });
    expect(upgraded.alreadyPatched).toBe(false);
    expect(upgraded.content.startsWith(PATCH_MARKER)).toBe(true);
    expect(upgraded.content).not.toContain(PATCH_MARKER_V1);
    expect(upgraded.content).toContain("editor._isFlushingPendingDiff = true;");
    expect(upgraded.content).toContain("slate.Editor.insertText(editor, diff.diff.text);");
    expect(upgraded.content).toContain(
      "if (IS_COMPOSING.get(_editorForTextString) || (IS_ANDROID && _pDiffsForTextString && _pDiffsForTextString.length > 0)) {"
    );
    expect(upgraded.content).toContain("_androidInputManagerR.hasPendingChanges()");
  });
});
