import React, { useCallback, useMemo, useRef, useState } from "react";
import { HeadingToolbar, Plate } from "@udecode/plate";
import { getEditorPlugins } from "./plugins";
import { ToolbarButtons } from "./ToolbarButtons";
import "./PlateEditor.css";

const DEFAULT_EDITOR_VALUE = [
  { type: "title", children: [{ text: "Task name" }] },
  { type: "p", children: [{ text: "" }] },
];

function normalizeValue(val) {
  if (Array.isArray(val) && val.length > 0) {
    return val;
  }
  return DEFAULT_EDITOR_VALUE;
}

export const PlateEditor = React.memo(function PlateEditor({
  content,
  forceResetContent,
  editorKey,
  contentChanged,
  onEditorReady,
  onCompositionStart,
  onCompositionUpdate,
  onCompositionEnd,
  readOnly = false,
  showDebug = false,
}) {
  const initialSource = forceResetContent !== undefined ? forceResetContent : content;
  const normalizedInitial = normalizeValue(initialSource);

  const resetCounterRef = useRef(0);
  const prevResetSourceRef = useRef(initialSource);
  const currentValueRef = useRef(normalizedInitial);
  const [debugValue, setDebugValue] = useState(normalizedInitial);

  if (editorKey === undefined && prevResetSourceRef.current !== initialSource) {
    prevResetSourceRef.current = initialSource;
    resetCounterRef.current += 1;
    currentValueRef.current = normalizedInitial;
  }

  const resolvedKey = editorKey !== undefined ? editorKey : resetCounterRef.current;

  const stableInitialRef = useRef({ key: null, value: normalizedInitial });
  if (stableInitialRef.current.key !== resolvedKey) {
    stableInitialRef.current = {
      key: resolvedKey,
      value: normalizedInitial,
    };
    currentValueRef.current = normalizedInitial;
  }

  const plugins = useMemo(() => getEditorPlugins(), []);
  const editableProps = useMemo(() => {
    const props = {
      placeholder: "Type...",
      spellCheck: true,
    };
    if (onCompositionStart) {
      props.onCompositionStart = onCompositionStart;
    }
    if (onCompositionUpdate) {
      props.onCompositionUpdate = onCompositionUpdate;
    }
    if (onCompositionEnd) {
      props.onCompositionEnd = onCompositionEnd;
    }
    return props;
  }, [onCompositionStart, onCompositionUpdate, onCompositionEnd]);

  const contentChangedRef = useRef(contentChanged);
  contentChangedRef.current = contentChanged;
  const showDebugRef = useRef(showDebug);
  showDebugRef.current = showDebug;

  const handleChange = useCallback((newValue) => {
    currentValueRef.current = newValue;
    if (showDebugRef.current) {
      setDebugValue(newValue);
    }
    if (contentChangedRef.current) {
      contentChangedRef.current(newValue);
    }
  }, []);

  const firstChildren = useMemo(
    () =>
      !readOnly ? (
        <HeadingToolbar className="plate-heading-toolbar">
          <ToolbarButtons onEditorReady={onEditorReady} />
        </HeadingToolbar>
      ) : null,
    [readOnly, onEditorReady]
  );

  return (
    <div className="plate-editor-wrapper">
      <Plate
        key={resolvedKey}
        id={editorKey !== undefined ? `plate-${resolvedKey}` : undefined}
        initialValue={stableInitialRef.current.value}
        onChange={handleChange}
        plugins={plugins}
        readOnly={readOnly}
        editableProps={editableProps}
        firstChildren={firstChildren}
      />

      {showDebug && (
        <div className="plate-debug-panel" data-testid="plate-debug-panel">
          <span>Plate content:</span>
          <br />
          <span>{JSON.stringify(currentValueRef.current || debugValue)}</span>
          <br />
          <span>Reset value:</span>
          <br />
          <span>{JSON.stringify(stableInitialRef.current.value)}</span>
        </div>
      )}
    </div>
  );
});

export default PlateEditor;
