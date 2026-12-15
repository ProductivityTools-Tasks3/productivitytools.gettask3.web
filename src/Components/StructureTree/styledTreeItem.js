import TreeItem from "@material-ui/lab/TreeItem";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import { useCallback, useState } from "react";
import { useDrag, useDrop } from "react-dnd";
import { Menu, MenuItem } from "@mui/material";
import { MdDragIndicator } from "react-icons/md";
import apiService from "../../services/apiService";
import { canMoveElement } from "./treeDragUtils";

function formatCreatedDate(created) {
  if (!created) return null;
  if (typeof created === "string") {
    const trimmed = created.trim();
    if (trimmed.startsWith("0001-01-01")) return null;
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) {
      return match[1];
    }
  }
  const date = new Date(created);
  if (isNaN(date.getTime()) || date.getFullYear() <= 1) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function StyledTreeItem(props) {
  const {
    nodeId,
    element,
    isRoot = false,
    changeParent,
    unDoneAction,
    finishAction,
    addAction,
    removeAction,
    onNodeSelect,
    showCreatedDate = true,
    showIds = false,
    isTouchDragging = false,
    isTouchDropTarget = false,
    onTouchDragStart,
    onTouchDragMove,
    onTouchDragEnd,
    onTouchDragCancel,
    ...rest
  } = props;

  const isRootNode = Boolean(isRoot || element?.type === "User" || element?.parentId === null);

  const [{ isDragging }, dragRef] = useDrag(
    () => ({
      type: "pet",
      item: () => element,
      canDrag: () => !isRootNode,
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
    }),
    [element, isRootNode]
  );

  const [{ isOver, canDrop }, dropRef] = useDrop(
    () => ({
      accept: "pet",
      canDrop: (item) => canMoveElement(item, element),
      drop: (item, monitor) => {
        if (monitor.didDrop()) return;
        if (canMoveElement(item, element) && changeParent) {
          changeParent(item, element.elementId);
        }
      },
      collect: (monitor) => ({
        isOver: monitor.isOver({ shallow: true }),
        canDrop: monitor.canDrop(),
      }),
    }),
    [element, changeParent]
  );

  const setRowRef = useCallback(
    (node) => {
      dropRef(node);
      if (!isRootNode) {
        dragRef(node);
      } else {
        dragRef(null);
      }
    },
    [dragRef, dropRef, isRootNode]
  );

  const itemChecked = (status) => status === "Finished";

  const handleCheckboxChange = (elementId, value) => {
    if (isRootNode) return;
    if (value) {
      unDoneAction(elementId, "New");
    } else {
      finishAction(elementId, "Finished");
    }
  };

  const [contextMenu, setContextMenu] = useState(null);
  const handleContextMenu = (event) => {
    setContextMenu(null);
    event.preventDefault();
    setContextMenu(
      contextMenu == null
        ? { mouseX: event.clientX + 2, mouseY: event.clientY - 6 }
        : null
    );
  };

  const handleClose = () => {
    setContextMenu(null);
  };

  const newTask = (event) => {
    event.stopPropagation();
    event.preventDefault();
    if (addAction) {
      addAction();
    }
    setContextMenu(null);
  };

  const remove = (event, el) => {
    event.stopPropagation();
    setContextMenu(null);
    apiService.remove(el.elementId);
    if (removeAction) {
      removeAction(el);
    }
  };

  const handleNameClick = (e) => {
    e.stopPropagation();
    if (onNodeSelect) {
      onNodeSelect(element.elementId);
    }
  };

  const handleCheckboxClick = (e) => {
    e.stopPropagation();
  };

  const handleDragHandleClick = (e) => {
    e.stopPropagation();
  };

  const handleHandleTouchStart = (e) => {
    if (isRootNode || !onTouchDragStart) return;
    e.stopPropagation();
    onTouchDragStart(element, e);
  };

  const handleHandleTouchMove = (e) => {
    if (isRootNode || !onTouchDragMove) return;
    e.stopPropagation();
    onTouchDragMove(e);
  };

  const handleHandleTouchEnd = (e) => {
    if (isRootNode || !onTouchDragEnd) return;
    e.stopPropagation();
    onTouchDragEnd(e);
  };

  const handleHandleTouchCancel = (e) => {
    if (isRootNode || !onTouchDragCancel) return;
    e.stopPropagation();
    onTouchDragCancel(e);
  };

  const hasInboxName = Boolean(element?.inboxName?.trim());
  const createdDate = formatCreatedDate(element?.created || element?.Created);
  const showDraggingState = isDragging || isTouchDragging;
  const showDropTargetState = (isOver && canDrop) || isTouchDropTarget;

  return (
    <TreeItem
      className="styledTreeItem"
      elementid={element.elementId}
      {...rest}
      nodeId={nodeId}
      label={
        <Box
          ref={setRowRef}
          data-tree-drop-id={element.elementId}
          onClick={handleNameClick}
          onContextMenu={handleContextMenu}
          className={`tree-node-box${showDraggingState ? " is-dragging" : ""}${
            showDropTargetState ? " is-drop-target" : ""
          }`}
        >
          <Menu
            open={contextMenu !== null}
            onClose={handleClose}
            anchorReference="anchorPosition"
            anchorPosition={
              contextMenu !== null
                ? { top: contextMenu.mouseY, left: contextMenu.mouseX }
                : undefined
            }
          >
            <MenuItem onClick={newTask}>
              New task under &nbsp;<b>{element.name}</b>
            </MenuItem>
            <MenuItem onClick={(e) => remove(e, element)}>
              Remove &nbsp;<b>{element.name}</b>
            </MenuItem>
          </Menu>
          {!isRootNode && (
            <span
              className="tree-drag-handle"
              title="Drag to move to another folder"
              aria-label={`Drag ${element.name} to move`}
              onClick={handleDragHandleClick}
              onTouchStart={handleHandleTouchStart}
              onTouchMove={handleHandleTouchMove}
              onTouchEnd={handleHandleTouchEnd}
              onTouchCancel={handleHandleTouchCancel}
            >
              <MdDragIndicator aria-hidden="true" />
            </span>
          )}
          <Checkbox
            className="checkbox task-checkbox"
            size="small"
            disabled={isRootNode}
            checked={itemChecked(element.status)}
            onClick={handleCheckboxClick}
            onChange={() => handleCheckboxChange(element.elementId, itemChecked(element.status))}
          />

          <span
            className={`${element.status} ${element.type} task-name-span ${
              hasInboxName ? "has-inbox-name" : ""
            }`}
            onClick={handleNameClick}
          >
            {showIds && element?.elementId != null && (
              <span
                className="task-id-badge"
                data-testid="tree-item-id"
                title={`ID: ${element.elementId}`}
              >
                #{element.elementId}
              </span>
            )}
            <span className="task-name-text">{element.name}</span>
            {element.elements && element.elements.length > 0 && (
              <span className="task-count-badge">{element.elements.length}</span>
            )}
            {showCreatedDate && createdDate && (
              <span className="task-created-date">{createdDate}</span>
            )}
            {showDraggingState && <span> 😱</span>}
            {showDropTargetState && <span className="drop-indicator">Drop Here!</span>}
          </span>
        </Box>
      }
    />
  );
}
