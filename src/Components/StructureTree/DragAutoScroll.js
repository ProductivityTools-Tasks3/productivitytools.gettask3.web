import { useEffect, useRef } from "react";
import { useDragLayer } from "react-dnd";

const WINDOW_TOP_EDGE_PX = 120;
const WINDOW_BOTTOM_EDGE_PX = 100;
const CONTAINER_EDGE_PX = 70;
const MIN_SPEED_PX_PER_FRAME = 4;
const MAX_SPEED_PX_PER_FRAME = 22;
const BASE_FRAME_MS = 16.67;
const MAX_DELTA_MS = 50;

export function computeEdgeScrollDelta(
  pointerY,
  topBound,
  bottomBound,
  edgeSizeTop,
  edgeSizeBottom,
  dtMs = BASE_FRAME_MS
) {
  if (
    typeof pointerY !== "number" ||
    !Number.isFinite(pointerY) ||
    bottomBound <= topBound
  ) {
    return 0;
  }

  const clampedDt = Math.min(Math.max(dtMs, 1), MAX_DELTA_MS);
  const frameScale = clampedDt / BASE_FRAME_MS;

  const distFromTop = pointerY - topBound;
  if (edgeSizeTop > 0 && distFromTop < edgeSizeTop) {
    const intensity = Math.min(1, Math.max(0, (edgeSizeTop - distFromTop) / edgeSizeTop));
    const speed =
      MIN_SPEED_PX_PER_FRAME +
      (MAX_SPEED_PX_PER_FRAME - MIN_SPEED_PX_PER_FRAME) * intensity * intensity;
    return -Math.round(speed * frameScale);
  }

  const distFromBottom = bottomBound - pointerY;
  if (edgeSizeBottom > 0 && distFromBottom < edgeSizeBottom) {
    const intensity = Math.min(
      1,
      Math.max(0, (edgeSizeBottom - distFromBottom) / edgeSizeBottom)
    );
    const speed =
      MIN_SPEED_PX_PER_FRAME +
      (MAX_SPEED_PX_PER_FRAME - MIN_SPEED_PX_PER_FRAME) * intensity * intensity;
    return Math.round(speed * frameScale);
  }

  return 0;
}

export function findScrollableAncestor(startEl) {
  let el = startEl;
  while (el && el !== document.body && el !== document.documentElement) {
    if (typeof el.scrollHeight === "number" && typeof el.clientHeight === "number") {
      if (el.scrollHeight > el.clientHeight + 1) {
        const style = window.getComputedStyle ? window.getComputedStyle(el) : null;
        const overflowY = style ? style.overflowY : "";
        if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") {
          return el;
        }
      }
    }
    el = el.parentElement;
  }
  return null;
}

export default function DragAutoScroll() {
  const { isDragging } = useDragLayer((monitor) => ({
    isDragging: monitor.isDragging(),
  }));

  const pointerRef = useRef(null);
  const rafIdRef = useRef(null);
  const lastTimestampRef = useRef(null);

  useEffect(() => {
    if (!isDragging) {
      pointerRef.current = null;
      lastTimestampRef.current = null;
      if (rafIdRef.current != null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      return undefined;
    }

    const handleDragOver = (event) => {
      const { clientX, clientY } = event;
      if (clientX === 0 && clientY === 0) {
        return;
      }
      pointerRef.current = { x: clientX, y: clientY };
    };

    const clearPointer = () => {
      pointerRef.current = null;
    };

    const tick = (timestamp) => {
      const prevTimestamp = lastTimestampRef.current;
      lastTimestampRef.current = timestamp;
      const dtMs = prevTimestamp != null ? timestamp - prevTimestamp : BASE_FRAME_MS;

      const pointer = pointerRef.current;
      if (pointer) {
        let scrolledContainer = false;

        if (typeof document.elementFromPoint === "function") {
          const targetEl = document.elementFromPoint(pointer.x, pointer.y);
          const scrollable = findScrollableAncestor(targetEl);
          if (scrollable) {
            const rect = scrollable.getBoundingClientRect();
            const containerDelta = computeEdgeScrollDelta(
              pointer.y,
              rect.top,
              rect.bottom,
              CONTAINER_EDGE_PX,
              CONTAINER_EDGE_PX,
              dtMs
            );
            const canScrollUp = containerDelta < 0 && scrollable.scrollTop > 0;
            const canScrollDown =
              containerDelta > 0 &&
              scrollable.scrollTop + scrollable.clientHeight < scrollable.scrollHeight - 1;
            if (canScrollUp || canScrollDown) {
              scrollable.scrollTop += containerDelta;
              scrolledContainer = true;
            }
          }
        }

        if (!scrolledContainer) {
          const windowDelta = computeEdgeScrollDelta(
            pointer.y,
            0,
            window.innerHeight,
            WINDOW_TOP_EDGE_PX,
            WINDOW_BOTTOM_EDGE_PX,
            dtMs
          );
          if (windowDelta !== 0) {
            window.scrollBy(0, windowDelta);
          }
        }
      }

      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    window.addEventListener("dragover", handleDragOver, { capture: true, passive: true });
    window.addEventListener("dragend", clearPointer, { capture: true });
    window.addEventListener("drop", clearPointer, { capture: true });
    window.addEventListener("blur", clearPointer);
    rafIdRef.current = window.requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("dragover", handleDragOver, { capture: true });
      window.removeEventListener("dragend", clearPointer, { capture: true });
      window.removeEventListener("drop", clearPointer, { capture: true });
      window.removeEventListener("blur", clearPointer);
      if (rafIdRef.current != null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      pointerRef.current = null;
      lastTimestampRef.current = null;
    };
  }, [isDragging]);

  return null;
}
