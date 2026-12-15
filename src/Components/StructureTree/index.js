import React, { useState, useRef, useCallback } from "react";
import TreeView from "@material-ui/lab/TreeView";
import { MdChevronRight, MdExpandMore } from "react-icons/md";
import StyledTreeItem from "./styledTreeItem";
import { canMoveElement } from "./treeDragUtils";
import { computeEdgeScrollDelta } from "./DragAutoScroll";

function findNodeById(node, id) {
  if (!node || id === undefined || id === null) return null;
  if (node.elementId !== undefined && node.elementId !== null && String(node.elementId) === String(id)) {
    return node;
  }
  if (Array.isArray(node.elements)) {
    for (const child of node.elements) {
      const found = findNodeById(child, id);
      if (found) return found;
    }
  }
  return null;
}

export default function StructureTree(props) {
  const [internalExpanded, setInternalExpanded] = useState([]);
  const [touchDragState, setTouchDragState] = useState(null);
  const touchDragRef = useRef(null);
  const containerRef = useRef(null);

  const expanded = props.expanded !== undefined ? props.expanded : internalExpanded;

  const selected =
    props.selectedElement?.elementId != null
      ? props.selectedElement.elementId.toString()
      : props.selected != null
      ? props.selected.toString()
      : "";

  const handleToggle = (event, nodeIds) => {
    if (props.onToggle) {
      props.onToggle(event, nodeIds);
    } else {
      setInternalExpanded(nodeIds);
    }
  };

  const { changeParentAction, list } = props;
  const changeparent = useCallback(
    (element, targetElementId) => {
      if (changeParentAction) {
        changeParentAction(element, targetElementId);
      }
    },
    [changeParentAction]
  );

  const handleTouchDragStart = useCallback((element) => {
    if (!element || element.elementId == null) return;
    touchDragRef.current = { sourceElement: element, targetElement: null };
    setTouchDragState({ sourceId: String(element.elementId), targetId: null });
  }, []);

  const handleTouchDragMove = useCallback(
    (event) => {
      const activeDrag = touchDragRef.current;
      if (!activeDrag) return;
      const touch = event.touches && event.touches[0];
      if (!touch) return;

      if (typeof window !== "undefined" && typeof window.scrollBy === "function") {
        const edgeDelta = computeEdgeScrollDelta(touch.clientY, 0, window.innerHeight, 90, 90);
        if (edgeDelta !== 0) {
          window.scrollBy(0, edgeDelta);
        }
      }

      let validTarget = null;
      if (typeof document !== "undefined" && typeof document.elementFromPoint === "function") {
        const hitEl = document.elementFromPoint(touch.clientX, touch.clientY);
        const dropEl = hitEl?.closest ? hitEl.closest("[data-tree-drop-id]") : null;
        const dropId = dropEl?.getAttribute("data-tree-drop-id");
        if (dropId != null) {
          const candidateTarget = findNodeById(list, dropId);
          if (candidateTarget && canMoveElement(activeDrag.sourceElement, candidateTarget)) {
            validTarget = candidateTarget;
          }
        }
      }

      const nextTargetId = validTarget ? String(validTarget.elementId) : null;
      const prevTargetId = activeDrag.targetElement ? String(activeDrag.targetElement.elementId) : null;
      activeDrag.targetElement = validTarget;
      if (nextTargetId !== prevTargetId) {
        setTouchDragState({
          sourceId: String(activeDrag.sourceElement.elementId),
          targetId: nextTargetId,
        });
      }
    },
    [list]
  );

  const handleTouchDragEnd = useCallback(() => {
    const activeDrag = touchDragRef.current;
    touchDragRef.current = null;
    setTouchDragState(null);
    if (
      activeDrag?.sourceElement &&
      activeDrag?.targetElement &&
      canMoveElement(activeDrag.sourceElement, activeDrag.targetElement)
    ) {
      changeparent(activeDrag.sourceElement, activeDrag.targetElement.elementId);
    }
  }, [changeparent]);

  const handleTouchDragCancel = useCallback(() => {
    touchDragRef.current = null;
    setTouchDragState(null);
  }, []);

  const showCreatedDate = props.showCreatedDate !== undefined ? props.showCreatedDate : true;
  const showIds = Boolean(props.showIds);

  function GetNode(node, isRoot = false) {
    if (node !== undefined && node !== null) {
      const nodeIdStr = node.elementId.toString();
      const sortedChildren = Array.isArray(node.elements)
        ? [...node.elements].sort((x, y) => {
            const xIsBag = x?.type === "TaskBag" ? 0 : 1;
            const yIsBag = y?.type === "TaskBag" ? 0 : 1;
            return xIsBag - yIsBag;
          })
        : [];

      return (
        <StyledTreeItem
          key={nodeIdStr}
          nodeId={nodeIdStr}
          element={node}
          isRoot={isRoot}
          changeParent={changeparent}
          unDoneAction={props.unDoneAction}
          finishAction={props.finishAction}
          addAction={() => props.addAction(node.elementId)}
          removeAction={props.removeAction}
          onNodeSelect={props.nodeSelect}
          showCreatedDate={showCreatedDate}
          showIds={showIds}
          isTouchDragging={touchDragState?.sourceId === nodeIdStr}
          isTouchDropTarget={touchDragState?.targetId === nodeIdStr}
          onTouchDragStart={handleTouchDragStart}
          onTouchDragMove={handleTouchDragMove}
          onTouchDragEnd={handleTouchDragEnd}
          onTouchDragCancel={handleTouchDragCancel}
        >
          {sortedChildren.map((x) => GetNode(x, false))}
        </StyledTreeItem>
      );
    }
    return null;
  }

  if (props && props.list && props.list.elements) {
    return (
      <div ref={containerRef} className="structureTree">
        <TreeView
          defaultCollapseIcon={<MdExpandMore className="tree-arrow-icon" />}
          defaultExpandIcon={<MdChevronRight className="tree-arrow-icon" />}
          defaultEndIcon={<span className="tree-leaf-spacer" />}
          onNodeToggle={handleToggle}
          expanded={expanded}
          selected={selected}
          className="tree"
        >
          {GetNode(props.list, true)}
        </TreeView>
      </div>
    );
  } else if (props && props.isLoading) {
    return (
      <div className="tree-loading-state" data-testid="tree-loading">
        <span className="tree-loading-spinner" aria-hidden="true" />
        <span>Loading tasks in background...</span>
      </div>
    );
  } else {
    return <div>still nothing</div>;
  }
}
