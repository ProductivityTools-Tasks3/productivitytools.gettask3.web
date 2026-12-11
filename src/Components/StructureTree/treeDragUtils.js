export function isDescendantElement(rootNode, targetId) {
  if (!rootNode || targetId === undefined || targetId === null) {
    return false;
  }
  const targetStr = String(targetId);
  if (
    rootNode.elementId !== undefined &&
    rootNode.elementId !== null &&
    String(rootNode.elementId) === targetStr
  ) {
    return true;
  }
  if (Array.isArray(rootNode.elements)) {
    for (const child of rootNode.elements) {
      if (isDescendantElement(child, targetStr)) {
        return true;
      }
    }
  }
  return false;
}

export function isRootTreeElement(element) {
  if (!element) return false;
  return element.type === "User" || element.parentId === null;
}

export function canMoveElement(sourceElement, targetElement) {
  if (!sourceElement || !targetElement) return false;
  if (
    sourceElement.elementId === undefined ||
    sourceElement.elementId === null ||
    targetElement.elementId === undefined ||
    targetElement.elementId === null
  ) {
    return false;
  }
  if (isRootTreeElement(sourceElement)) {
    return false;
  }

  const sourceIdStr = String(sourceElement.elementId);
  const targetIdStr = String(targetElement.elementId);

  if (sourceIdStr === targetIdStr) {
    return false;
  }

  if (
    sourceElement.parentId !== undefined &&
    sourceElement.parentId !== null &&
    String(sourceElement.parentId) === targetIdStr
  ) {
    return false;
  }

  if (isDescendantElement(sourceElement, targetIdStr)) {
    return false;
  }

  return true;
}

export function findParentElement(root, targetElementId) {
  if (!root || targetElementId === undefined || targetElementId === null) {
    return null;
  }
  const targetStr = String(targetElementId);
  if (Array.isArray(root.elements)) {
    for (const child of root.elements) {
      if (
        child &&
        child.elementId !== undefined &&
        child.elementId !== null &&
        String(child.elementId) === targetStr
      ) {
        return root;
      }
      const found = findParentElement(child, targetStr);
      if (found) {
        return found;
      }
    }
  }
  return null;
}
