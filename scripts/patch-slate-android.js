const fs = require("fs");
const path = require("path");

const PATCH_MARKER_V1 = "/* SLATE_TABLET_AUTOCOMPLETE_PATCH_V1 */";
const PATCH_MARKER = "/* SLATE_TABLET_AUTOCOMPLETE_PATCH_V2 */";

const targets = [
  path.join(__dirname, "..", "node_modules", "slate-react", "dist", "index.es.js"),
  path.join(__dirname, "..", "node_modules", "slate-react", "dist", "index.js"),
];

function patchSlateReactSource(rawContent, { isCjs = false } = {}) {
  if (rawContent.includes(PATCH_MARKER)) {
    return { content: rawContent, alreadyPatched: true };
  }

  // Allow seamless upgrade from V1-patched files in existing node_modules
  let content = rawContent.replace(/^\/\* SLATE_TABLET_AUTOCOMPLETE_PATCH_V1 \*\/\r?\n/, "");

  const NodeRef = isCjs ? "slate.Node" : "Node";
  const PathRef = isCjs ? "slate.Path" : "Path";
  const RangeRef = isCjs ? "slate.Range" : "Range";
  const EditorRef = isCjs ? "slate.Editor" : "Editor";

  // 1. Detect Android tablets in Chrome "Desktop Site" mode (Linux + touch points) and iPadOS 13+ tablets
  if (!content.includes("navigator.maxTouchPoints > 1")) {
    content = content.replace(
      "var IS_IOS = typeof navigator !== 'undefined' && typeof window !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;",
      "var IS_IOS = typeof navigator !== 'undefined' && typeof window !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (/Mac OS X/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) && !window.MSStream;"
    );
  }
  if (!content.includes("navigator.maxTouchPoints > 0")) {
    content = content.replace(
      "var IS_ANDROID = typeof navigator !== 'undefined' && /Android/.test(navigator.userAgent);",
      "var IS_ANDROID = typeof navigator !== 'undefined' && (/Android/.test(navigator.userAgent) || (/Linux/.test(navigator.userAgent) && navigator.maxTouchPoints > 0));"
    );
  }

  // 2. Strip \uFEFF anywhere in data-slate-zero-width during toSlatePoint
  content = content.replace(
    /if \(el\.textContent\.startsWith\(['"]\\uFEFF['"]\)\) \{\s*el\.textContent = el\.textContent\.slice\(1\);\s*\}/g,
    "el.textContent = el.textContent.replace(/\\uFEFF/g, '');"
  );

  // 3. Always render \uFEFF in ZeroWidthString so composing in an empty leaf doesn't create an unmanaged text node
  content = content.replace(
    /!IS_ANDROID \|\| !isLineBreak \? ['"]\\uFEFF['"] : null/g,
    "'\\uFEFF'"
  );

  // 4. Guard TextString from overwriting DOM textContent while actively composing (any platform)
  //    or while Android still has uncommitted pending diffs (e.g. during RESOLVE_DELAY)
  const v1TextStringCondition =
    "if (IS_ANDROID && IS_COMPOSING.get(_editorForTextString) && _pDiffsForTextString && _pDiffsForTextString.length > 0) {";
  const v2TextStringCondition =
    "if (IS_COMPOSING.get(_editorForTextString) || (IS_ANDROID && _pDiffsForTextString && _pDiffsForTextString.length > 0)) {";

  if (content.includes(v1TextStringCondition)) {
    content = content.replace(v1TextStringCondition, v2TextStringCondition);
  } else if (!content.includes(v2TextStringCondition)) {
    content = content.replace(
      /var TextString = (?:function TextString\(props\)|props =>) \{([\s\S]*?)if \(ref\.current && ref\.current\.textContent !== textWithTrailing\) \{\s*ref\.current\.textContent = textWithTrailing;\s*\}/,
      (match, prefix) => {
        return `var TextString = function TextString(props) {
  var _editorForTextString = useSlateStatic();${prefix}if (ref.current && ref.current.textContent !== textWithTrailing) {
      var _pDiffsForTextString = EDITOR_TO_PENDING_DIFFS.get(_editorForTextString);
      ${v2TextStringCondition}
        var _winSel = ReactEditor.getWindow(_editorForTextString).getSelection();
        var _compNode = _winSel ? _winSel.anchorNode : null;
        if (_compNode && ref.current.contains(_compNode)) {
          return;
        }
      }
      ref.current.textContent = textWithTrailing;
    }`;
      }
    );
  }

  // 5. Track lastCompositionActivity, defer mid-composition flush, reconcile DOM text in performAction,
  //    and mark internal pending-diff replay so app insertText overrides never misfire during flush()
  if (!content.includes("isCompositionLive")) {
    content = content.replace(
      "var insertPositionHint = false;",
      `var insertPositionHint = false;
  var lastCompositionActivity = 0;
  var isCompositionLive = function () {
    if (!IS_COMPOSING.get(editor)) return false;
    return Date.now() - lastCompositionActivity < 5000;
  };
  var syncCurrentLeafDOMText = function () {
    try {
      if (editor.selection) {
        var _lPath = editor.selection.anchor.path;
        var _sLeaf = ${NodeRef}.leaf(editor, _lPath);
        var _dTextEl = ReactEditor.toDOMNode(editor, _sLeaf);
        var _sSpan = _dTextEl && _dTextEl.querySelector('[data-slate-string]');
        if (_sSpan && _sSpan.textContent !== _sLeaf.text && _sSpan.textContent !== _sLeaf.text + '\\n') {
          _sSpan.textContent = _sLeaf.text;
        }
      }
    } catch (_err) {}
  };`
    );
  }

  if (!content.includes("action.run();\n    syncCurrentLeafDOMText();")) {
    content = content.replace(
      "action.run();\n  };",
      "action.run();\n    syncCurrentLeafDOMText();\n  };"
    );
  }

  if (!content.includes("if (!hasPendingAction() && isCompositionLive() && hasPendingDiffs())")) {
    content = content.replace(
      "if (!hasPendingDiffs() && !hasPendingAction()) {\n      applyPendingSelection();\n      return;\n    }",
      `if (!hasPendingAction() && isCompositionLive() && hasPendingDiffs()) {
      flushTimeoutId = setTimeout(flush, 50);
      return;
    }
    if (!hasPendingDiffs() && !hasPendingAction()) {
      applyPendingSelection();
      return;
    }`
    );
  }

  if (!content.includes("editor._isFlushingPendingDiff")) {
    content = content.replace(
      `if (diff.diff.text) {\n        ${EditorRef}.insertText(editor, diff.diff.text);\n      } else {\n        ${EditorRef}.deleteFragment(editor);\n      }`,
      `editor._isFlushingPendingDiff = true;\n      try {\n        if (diff.diff.text) {\n          ${EditorRef}.insertText(editor, diff.diff.text);\n        } else {\n          ${EditorRef}.deleteFragment(editor);\n        }\n      } finally {\n        editor._isFlushingPendingDiff = false;\n      }`
    );
  }

  if (!content.includes("IS_COMPOSING.set(editor, true);\n    lastCompositionActivity = Date.now();")) {
    content = content.replace(
      "IS_COMPOSING.set(editor, true);",
      "IS_COMPOSING.set(editor, true);\n    lastCompositionActivity = Date.now();"
    );
  }

  if (!content.includes("IS_COMPOSING.set(editor, false);\n      flush();\n      syncCurrentLeafDOMText();")) {
    content = content.replace(
      "IS_COMPOSING.set(editor, false);\n      flush();",
      "IS_COMPOSING.set(editor, false);\n      flush();\n      syncCurrentLeafDOMText();"
    );
  }

  // 6. In handleDOMBeforeInput: update lastCompositionActivity and expand collapsed targetRange
  //    when selecting an autocomplete suggestion (clamping offset to _effText.length so normalizeRange never drops the action)
  if (!content.includes("if (type === 'insertCompositionText' || type === 'deleteCompositionText')")) {
    content = content.replace(
      "if (insertPositionHint !== false && type !== 'insertText' && type !== 'insertCompositionText') {",
      `if (type === 'insertCompositionText' || type === 'deleteCompositionText') {
      lastCompositionActivity = Date.now();
    }
    if (insertPositionHint !== false && type !== 'insertText' && type !== 'insertCompositionText') {`
    );
  }

  const v1AutocompleteSnippet = `var _beforeCursor = _effText.slice(0, _anchorPt.offset);
                var _wordMatch = _beforeCursor.match(/([^\\s.,!?;:()[\\]{}"'\`~@#$%^&*+=<>\\\\/|]+)$/);
                if (_wordMatch) {
                  var _typedWord = _wordMatch[1];
                  var _norm = function (s) { return s.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLowerCase(); };
                  var _normTrimmed = _norm(_trimmed);
                  var _normTyped = _norm(_typedWord);
                  var _isCompType = type === 'insertCompositionText' || type === 'insertFromComposition' || type === 'insertReplacementText';
                  if ((_normTrimmed.startsWith(_normTyped) && _normTrimmed.length >= _normTyped.length) || (_isCompType && _normTrimmed[0] === _normTyped[0])) {
                    var _wordStartOffset = _anchorPt.offset - _typedWord.length;
                    var _wordRange = {
                      anchor: { path: _anchorPt.path, offset: _wordStartOffset },
                      focus: _anchorPt
                    };`;

  const v2AutocompleteSnippet = `var _clampedOffset = Math.min(_anchorPt.offset, _effText.length);
                var _beforeCursor = _effText.slice(0, _clampedOffset);
                var _wordMatch = _beforeCursor.match(/([^\\s.,!?;:()[\\]{}"'\`~@#$%^&*+=<>\\\\/|]+)$/);
                if (_wordMatch) {
                  var _typedWord = _wordMatch[1];
                  var _norm = function (s) { return s.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLowerCase(); };
                  var _normTrimmed = _norm(_trimmed);
                  var _normTyped = _norm(_typedWord);
                  var _isCompType = type === 'insertCompositionText' || type === 'insertFromComposition' || type === 'insertReplacementText';
                  if ((_normTrimmed.startsWith(_normTyped) && _normTrimmed.length >= _normTyped.length) || (_isCompType && _normTrimmed[0] === _normTyped[0])) {
                    var _wordStartOffset = _clampedOffset - _typedWord.length;
                    var _wordRange = {
                      anchor: { path: _anchorPt.path, offset: _wordStartOffset },
                      focus: { path: _anchorPt.path, offset: _clampedOffset }
                    };`;

  if (content.includes(v1AutocompleteSnippet)) {
    content = content.replace(v1AutocompleteSnippet, v2AutocompleteSnippet);
  } else if (!content.includes("var _clampedOffset = Math.min(_anchorPt.offset, _effText.length);")) {
    const autocompleteRangeExpansionCode = `
          if ((type === 'insertCompositionText' || type === 'insertFromComposition' || type === 'insertReplacementText' || type === 'insertText') && _text && ${RangeRef}.isCollapsed(targetRange)) {
            var _trimmed = _text.trim();
            if (_trimmed.length >= 2 && !/^\\s/.test(_text) && !/\\s/.test(_trimmed)) {
              try {
                var _anchorPt = targetRange.anchor;
                var _leafNode = ${NodeRef}.leaf(editor, _anchorPt.path);
                var _pDiffs = EDITOR_TO_PENDING_DIFFS.get(editor);
                var _relDiff = _pDiffs && _pDiffs.find(function (c) { return ${PathRef}.equals(c.path, _anchorPt.path); });
                var _effText = _relDiff ? applyStringDiff(_leafNode.text, _relDiff.diff) : _leafNode.text;
                ${v2AutocompleteSnippet}
                    return scheduleAction(function () {
                      return ${EditorRef}.insertText(editor, _text);
                    }, {
                      at: _wordRange
                    });
                  }
                }
              } catch (_e) {}
            }
          }
`;

    content = content.replace(
      `if (${PathRef}.equals(targetRange.anchor.path, targetRange.focus.path)) {`,
      `${autocompleteRangeExpansionCode}
          if (${PathRef}.equals(targetRange.anchor.path, targetRange.focus.path)) {`
    );
  }

  // 7. Guard Editable's layout effect from yanking DOM selection backward during active composition
  //    or while pending Android diffs/actions have not yet flushed
  const unpatchedEditableSelectionGuard =
    "if (!domSelection || !ReactEditor.isFocused(editor) || (_androidInputManagerR = androidInputManagerRef.current) !== null && _androidInputManagerR !== void 0 && _androidInputManagerR.hasPendingAction()) {";
  const patchedEditableSelectionGuard =
    "if (!domSelection || !ReactEditor.isFocused(editor) || ((_androidInputManagerR = androidInputManagerRef.current) !== null && _androidInputManagerR !== void 0 && _androidInputManagerR.hasPendingChanges()) || (IS_COMPOSING.get(editor) && !((_androidInputManagerR = androidInputManagerRef.current) !== null && _androidInputManagerR !== void 0 && _androidInputManagerR.isFlushing() === 'action'))) {";

  if (content.includes(unpatchedEditableSelectionGuard)) {
    content = content.replace(unpatchedEditableSelectionGuard, patchedEditableSelectionGuard);
  }

  // 8. On Android, let handleCompositionEnd clear IS_COMPOSING after RESOLVE_DELAY instead of clearing it
  //    synchronously in onCompositionEnd (which exposed a 25ms window where re-renders could wipe DOM text)
  content = content.replace(
    /if \(ReactEditor\.isComposing\(editor\)\) \{\s*setIsComposing\(false\);\s*IS_COMPOSING\.set\(editor, false\);\s*\}/,
    "if (!IS_ANDROID && ReactEditor.isComposing(editor)) {\n          setIsComposing(false);\n          IS_COMPOSING.set(editor, false);\n        }"
  );

  content = content.replace(
    /if \(!ReactEditor\.isComposing\(editor\)\) \{\s*setIsComposing\(true\);\s*IS_COMPOSING\.set\(editor, true\);\s*\}/,
    "if (!ReactEditor.isComposing(editor)) {\n          if (!IS_ANDROID) {\n            setIsComposing(true);\n          }\n          IS_COMPOSING.set(editor, true);\n        }"
  );

  content = `${PATCH_MARKER}\n${content}`;
  return { content, alreadyPatched: false };
}

function patchFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const rawContent = fs.readFileSync(filePath, "utf8");
  const isCjs = filePath.endsWith("index.js") && !filePath.endsWith("index.es.js");
  const { content, alreadyPatched } = patchSlateReactSource(rawContent, { isCjs });

  if (alreadyPatched) {
    console.log(`[patch-slate-android] Already patched: ${path.relative(process.cwd(), filePath)}`);
    return;
  }

  fs.writeFileSync(filePath, content, "utf8");
  console.log(`[patch-slate-android] Patched successfully: ${path.relative(process.cwd(), filePath)}`);
}

if (require.main === module) {
  targets.forEach(patchFile);
}

module.exports = {
  PATCH_MARKER,
  PATCH_MARKER_V1,
  patchSlateReactSource,
  patchFile,
};
