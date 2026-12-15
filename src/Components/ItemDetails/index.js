import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  MdSave,
  MdRefresh,
  MdPlayArrow,
  MdCheckCircleOutline,
  MdUndo,
  MdInbox,
} from "react-icons/md";
import moment from "moment";

import apiService from "../../services/apiService";
import statusService from "../../services/statusService";
import {
  FormControlLabel,
  Switch,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
} from "@mui/material";
import PlateEditor from "../PlateEditor";
import BagCharts from "../BagCharts";

export const AUTOSAVE_DEBOUNCE_MS = 2000;
export const AUTOSAVE_MAX_WAIT_MS = 20000;
export const COMPOSITION_MAX_DURATION_MS = 10000;
export const COMPOSITION_SETTLE_DELAY_MS = 150;

const DEFAULT_TASK_DETAILS = [
  { type: "title", children: [{ text: "Task name" }] },
  { type: "p", children: [{ text: "" }] },
];

function formatHeaderDate(value) {
  if (!value) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("0001-01-01")) return null;
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const parsed = new Date(value);
  if (isNaN(parsed.getTime()) || parsed.getFullYear() <= 1) return null;
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, "0");
  const d = String(parsed.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseElementDetails(el) {
  if (el?.details) {
    try {
      const parsed = JSON.parse(el.details);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch (err) {
      console.error("Failed to parse details JSON", err);
    }
  }
  if (el) {
    return [
      { type: "title", children: [{ text: el.name || "" }] },
      { type: "p", children: [{ text: "" }] },
    ];
  }
  return DEFAULT_TASK_DETAILS;
}

function extractTitleText(nodes) {
  if (!Array.isArray(nodes) || nodes.length === 0) return undefined;
  const firstBlock = nodes[0];
  if (!firstBlock || !Array.isArray(firstBlock.children)) return undefined;
  return firstBlock.children
    .map((child) => (typeof child?.text === "string" ? child.text : ""))
    .join("");
}

function computeDetailsSignature(nodes) {
  try {
    return JSON.stringify(nodes || []);
  } catch {
    return "";
  }
}

function getSessionKey(el) {
  if (!el) return null;
  if (el._clientInstanceId) return String(el._clientInstanceId);
  if (el.elementId !== null && el.elementId !== undefined) return String(el.elementId);
  return "new";
}

function createSaveStatusStore() {
  let state = { saveStatus: "idle", lastSavedAt: null };
  const listeners = new Set();
  return {
    getState: () => state,
    setState: (updater) => {
      const next = typeof updater === "function" ? updater(state) : { ...state, ...updater };
      if (next.saveStatus === state.saveStatus && next.lastSavedAt === state.lastSavedAt) {
        return;
      }
      state = next;
      listeners.forEach((listener) => listener(state));
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const SaveStatusBadge = React.memo(function SaveStatusBadge({ statusStore }) {
  const [state, setState] = useState(() => statusStore.getState());

  useEffect(() => {
    setState(statusStore.getState());
    return statusStore.subscribe(setState);
  }, [statusStore]);

  const { saveStatus, lastSavedAt } = state;
  const formattedLastSaved = lastSavedAt ? moment(lastSavedAt).format("HH:mm:ss") : null;

  let label = null;
  if (saveStatus === "saving") {
    label = "saving...";
  } else if (saveStatus === "error") {
    label = formattedLastSaved ? `save failed, last saved ${formattedLastSaved}` : "save failed";
  } else if (saveStatus === "dirty") {
    label = formattedLastSaved ? `unsaved, last saved ${formattedLastSaved}` : "unsaved...";
  } else if (saveStatus === "saved" && formattedLastSaved) {
    label = `last saved ${formattedLastSaved}`;
  }

  if (!label) {
    return null;
  }

  return (
    <span
      className={`task-save-status status-${saveStatus}`}
      data-testid="task-save-status"
    >
      ({label})
    </span>
  );
});

export default function ItemDetails({
  selectedElement,
  isRoot = false,
  treeVersion = 0,
  treeRefreshNonce = 0,
  showDebug = false,
  onChange,
  onElementSaved,
  onElementRefreshed,
  saveNewElement,
  finishAction,
  unDoneAction,
  onBack,
}) {
  const sessionKey = getSessionKey(selectedElement);

  const [saveStatusStore] = useState(() => createSaveStatusStore());
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [inboxDialogOpen, setInboxDialogOpen] = useState(false);
  const [inboxNameInput, setInboxNameInput] = useState("");

  const activeSessionKeyRef = useRef(sessionKey);
  const sessionGenerationRef = useRef(0);
  const refreshRequestIdRef = useRef(0);
  const elementRef = useRef(selectedElement);
  const detailsRef = useRef(parseElementDetails(selectedElement));
  const initialTitleTextRef = useRef(extractTitleText(detailsRef.current));
  const lastSavedSignatureRef = useRef(
    selectedElement?.elementId != null ? computeDetailsSignature(detailsRef.current) : null
  );

  // Scoped in-flight entry: { sessionKey, generation, promise, savingSignature, isAdd } | null
  const inFlightSaveRef = useRef(null);
  const pendingAutosaveAfterFlightRef = useRef(false);
  const isComposingRef = useRef(false);
  const compositionActivityAtRef = useRef(0);
  const pendingAutosaveAfterCompositionRef = useRef(false);
  const compositionSettleTimerRef = useRef(null);
  const debounceTimerRef = useRef(null);
  const maxWaitTimerRef = useRef(null);
  const autoCreatedSessionRef = useRef(null);
  const isUnmountedRef = useRef(false);
  const pendingSwitchFlushRef = useRef(null);
  const lastTreeRefreshNonceRef = useRef(treeRefreshNonce);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onElementSavedRef = useRef(onElementSaved);
  onElementSavedRef.current = onElementSaved;
  const onElementRefreshedRef = useRef(onElementRefreshed);
  onElementRefreshedRef.current = onElementRefreshed;
  const saveNewElementRef = useRef(saveNewElement);
  saveNewElementRef.current = saveNewElement;

  const setSaveStatus = useCallback(
    (nextStatus) => {
      saveStatusStore.setState((prev) => ({
        ...prev,
        saveStatus: typeof nextStatus === "function" ? nextStatus(prev.saveStatus) : nextStatus,
      }));
    },
    [saveStatusStore]
  );

  const isCurrentSessionInFlight = useCallback(() => {
    const flight = inFlightSaveRef.current;
    return Boolean(
      flight &&
        flight.sessionKey === activeSessionKeyRef.current &&
        flight.generation === sessionGenerationRef.current
    );
  }, []);

  // Synchronously reconcile session transitions before rendering PlateEditor so switching tasks
  // never flashes stale content and null -> newId keeps the exact same editor session without remounting.
  if (sessionKey !== activeSessionKeyRef.current) {
    const prevSessionKey = activeSessionKeyRef.current;
    const prevEl = elementRef.current;
    const prevDetails = detailsRef.current;
    const prevInitialTitle = initialTitleTextRef.current;
    const prevLastSavedSig = lastSavedSignatureRef.current;
    const prevSig = computeDetailsSignature(prevDetails);
    const prevFlight =
      inFlightSaveRef.current && inFlightSaveRef.current.sessionKey === prevSessionKey
        ? inFlightSaveRef.current
        : null;

    if (prevEl) {
      if (prevEl.elementId != null) {
        if (prevFlight) {
          // Skip duplicate write if the in-flight save is already persisting this exact snapshot;
          // otherwise chain the follow-up save strictly after prevFlight settles.
          if (prevSig !== prevFlight.savingSignature) {
            pendingSwitchFlushRef.current = {
              type: "update",
              element: prevEl,
              details: prevDetails,
              initialTitle: prevInitialTitle,
              afterPromise: prevFlight.promise,
            };
          }
        } else if (prevSig !== prevLastSavedSig) {
          pendingSwitchFlushRef.current = {
            type: "update",
            element: prevEl,
            details: prevDetails,
            initialTitle: prevInitialTitle,
            afterPromise: null,
          };
        }
      } else if (prevFlight && prevFlight.isAdd && prevSig !== prevFlight.savingSignature) {
        // User edited a brand-new task while autoCreate addElement was in flight, then switched away.
        // Chain a follow-up updateElement once addElement resolves with newId so edits aren't lost.
        pendingSwitchFlushRef.current = {
          type: "postAddUpdate",
          element: prevEl,
          details: prevDetails,
          initialTitle: prevInitialTitle,
          afterPromise: prevFlight.promise,
        };
      }
    }

    sessionGenerationRef.current += 1;
    refreshRequestIdRef.current += 1;
    activeSessionKeyRef.current = sessionKey;
    elementRef.current = selectedElement;
    const nextDetails = parseElementDetails(selectedElement);
    detailsRef.current = nextDetails;
    initialTitleTextRef.current = extractTitleText(nextDetails);
    lastSavedSignatureRef.current =
      selectedElement?.elementId != null ? computeDetailsSignature(nextDetails) : null;
    pendingAutosaveAfterFlightRef.current = false;
    pendingAutosaveAfterCompositionRef.current = false;
    isComposingRef.current = false;
  } else if (selectedElement) {
    // Keep latest metadata from parent (e.g., assigned elementId, updated parentId/status/type/inboxName)
    // WITHOUT clobbering live in-editor detailsRef.current!
    const prevEl = elementRef.current;
    const resolvedElementId =
      selectedElement.elementId != null ? selectedElement.elementId : prevEl?.elementId ?? null;
    elementRef.current = {
      ...prevEl,
      ...selectedElement,
      elementId: resolvedElementId,
    };
  } else {
    elementRef.current = null;
  }

  const clearAutosaveTimers = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (maxWaitTimerRef.current) {
      clearTimeout(maxWaitTimerRef.current);
      maxWaitTimerRef.current = null;
    }
  }, []);

  const clearCompositionSettleTimer = useCallback(() => {
    if (compositionSettleTimerRef.current) {
      clearTimeout(compositionSettleTimerRef.current);
      compositionSettleTimerRef.current = null;
    }
  }, []);

  const isCompositionActive = useCallback(() => {
    if (!isComposingRef.current) return false;
    if (Date.now() - compositionActivityAtRef.current > COMPOSITION_MAX_DURATION_MS) {
      isComposingRef.current = false;
      return false;
    }
    return true;
  }, []);

  const hasUnsavedChanges = useCallback(() => {
    const current = elementRef.current;
    if (!current) return false;
    if (current.elementId == null) return true;
    return computeDetailsSignature(detailsRef.current) !== lastSavedSignatureRef.current;
  }, []);

  const resolveNameForSave = (el, liveDetails, baselineTitle) => {
    const currentBlockTitle = extractTitleText(liveDetails);
    if (currentBlockTitle !== undefined && currentBlockTitle !== baselineTitle) {
      return currentBlockTitle;
    }
    return el?.name ?? currentBlockTitle ?? "";
  };

  const triggerAutosaveNowRef = useRef(null);
  const performSaveRef = useRef(null);

  const scheduleAutosave = useCallback(() => {
    if (isUnmountedRef.current || !elementRef.current) {
      return;
    }
    setSaveStatus((prev) => (prev === "saving" ? prev : "dirty"));
    if (isCurrentSessionInFlight()) {
      pendingAutosaveAfterFlightRef.current = true;
      return;
    }
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      if (triggerAutosaveNowRef.current) {
        triggerAutosaveNowRef.current();
      }
    }, AUTOSAVE_DEBOUNCE_MS);

    if (!maxWaitTimerRef.current) {
      maxWaitTimerRef.current = setTimeout(() => {
        maxWaitTimerRef.current = null;
        if (triggerAutosaveNowRef.current) {
          triggerAutosaveNowRef.current();
        }
      }, AUTOSAVE_MAX_WAIT_MS);
    }
  }, [isCurrentSessionInFlight, setSaveStatus]);

  const performSave = useCallback(
    async ({ silent = false } = {}) => {
      const targetSessionKey = activeSessionKeyRef.current;
      const targetGeneration = sessionGenerationRef.current;
      clearAutosaveTimers();

      const existingFlight = inFlightSaveRef.current;
      if (
        existingFlight &&
        existingFlight.sessionKey === targetSessionKey &&
        existingFlight.generation === targetGeneration
      ) {
        if (silent) {
          pendingAutosaveAfterFlightRef.current = true;
          return existingFlight.promise;
        }
        try {
          await existingFlight.promise;
        } catch {
          // Continue with explicit save using latest live content
        }
        if (
          isUnmountedRef.current ||
          activeSessionKeyRef.current !== targetSessionKey ||
          sessionGenerationRef.current !== targetGeneration
        ) {
          return null;
        }
      }

      const currentEl = elementRef.current;
      if (!currentEl) return null;

      const latestDetails = detailsRef.current || parseElementDetails(currentEl);
      const savingSignature = computeDetailsSignature(latestDetails);
      const detailsJson = JSON.stringify(latestDetails);
      const nameToSave = resolveNameForSave(currentEl, latestDetails, initialTitleTextRef.current);
      const isAdd = currentEl.elementId === null || currentEl.elementId === undefined;

      const executeSave = async () => {
        const isCurrentGen = () =>
          !isUnmountedRef.current &&
          activeSessionKeyRef.current === targetSessionKey &&
          sessionGenerationRef.current === targetGeneration;

        if (isCurrentGen()) {
          setSaveStatus("saving");
        }

        try {
          if (isAdd) {
            const newId = silent
              ? await apiService.addElement(currentEl.parentId, nameToSave, detailsJson, {
                  silent: true,
                })
              : await apiService.addElement(currentEl.parentId, nameToSave, detailsJson);

            const stillCurrent = isCurrentGen();
            if (saveNewElementRef.current) {
              saveNewElementRef.current(
                newId,
                detailsJson,
                nameToSave,
                currentEl._clientInstanceId,
                currentEl,
                stillCurrent
              );
            }

            if (stillCurrent) {
              elementRef.current = {
                ...elementRef.current,
                elementId: newId,
                name: nameToSave,
                details: detailsJson,
                detailsType: "Slate",
                autoCreate: false,
              };
              lastSavedSignatureRef.current = savingSignature;
              initialTitleTextRef.current = extractTitleText(latestDetails);

              const liveSignatureAfterSave = computeDetailsSignature(detailsRef.current);
              saveStatusStore.setState({
                lastSavedAt: new Date(),
                saveStatus: liveSignatureAfterSave !== savingSignature ? "dirty" : "saved",
              });
            }
            return newId;
          } else {
            if (silent) {
              await apiService.updateElement(
                currentEl.parentId,
                currentEl.elementId,
                nameToSave,
                detailsJson,
                { silent: true }
              );
            } else {
              await apiService.updateElement(
                currentEl.parentId,
                currentEl.elementId,
                nameToSave,
                detailsJson
              );
            }

            const sameSession =
              !isUnmountedRef.current && activeSessionKeyRef.current === targetSessionKey;
            const stillCurrent = sameSession && sessionGenerationRef.current === targetGeneration;

            // Fence off stale pre-refresh completions on the same session so they can NEVER
            // overwrite freshly refreshed server content or tree state.
            if (sameSession && !stillCurrent) {
              return currentEl.elementId;
            }

            if (stillCurrent) {
              if (onElementSavedRef.current) {
                onElementSavedRef.current(
                  currentEl.elementId,
                  { name: nameToSave, details: detailsJson, detailsType: "Slate" },
                  { silent }
                );
              } else if (onChangeRef.current) {
                if (nameToSave !== currentEl.name) {
                  onChangeRef.current("name", nameToSave);
                }
                onChangeRef.current("details", detailsJson);
              }

              elementRef.current = {
                ...elementRef.current,
                name: nameToSave,
                details: detailsJson,
                detailsType: "Slate",
              };
              lastSavedSignatureRef.current = savingSignature;
              initialTitleTextRef.current = extractTitleText(latestDetails);

              const liveSignatureAfterSave = computeDetailsSignature(detailsRef.current);
              saveStatusStore.setState({
                lastSavedAt: new Date(),
                saveStatus: liveSignatureAfterSave !== savingSignature ? "dirty" : "saved",
              });
            } else if (!isUnmountedRef.current && onElementSavedRef.current) {
              // User switched to another task while this save completed: keep the old task's
              // tree node synced without touching the currently selected task.
              onElementSavedRef.current(
                currentEl.elementId,
                { name: nameToSave, details: detailsJson, detailsType: "Slate" },
                { silent: true }
              );
            }

            return currentEl.elementId;
          }
        } catch (err) {
          if (isCurrentGen()) {
            setSaveStatus("error");
          }
          throw err;
        }
      };

      const promise = executeSave();
      const flightEntry = {
        sessionKey: targetSessionKey,
        generation: targetGeneration,
        promise,
        savingSignature,
        isAdd,
      };
      inFlightSaveRef.current = flightEntry;

      try {
        return await promise;
      } finally {
        if (inFlightSaveRef.current === flightEntry) {
          inFlightSaveRef.current = null;
        }
        if (
          !isUnmountedRef.current &&
          activeSessionKeyRef.current === targetSessionKey &&
          sessionGenerationRef.current === targetGeneration
        ) {
          const shouldFollowUp = pendingAutosaveAfterFlightRef.current;
          pendingAutosaveAfterFlightRef.current = false;
          if (shouldFollowUp && hasUnsavedChanges()) {
            if (isCompositionActive()) {
              pendingAutosaveAfterCompositionRef.current = true;
            } else {
              performSave({ silent: true }).catch(() => {});
            }
          } else if (hasUnsavedChanges()) {
            scheduleAutosave();
          }
        }
      }
    },
    [clearAutosaveTimers, hasUnsavedChanges, isCompositionActive, saveStatusStore, scheduleAutosave, setSaveStatus]
  );

  performSaveRef.current = performSave;

  const triggerAutosaveNow = useCallback(
    ({ forceDuringComposition = false } = {}) => {
      clearAutosaveTimers();
      if (isUnmountedRef.current || !elementRef.current) return;
      if (!forceDuringComposition && isCompositionActive()) {
        pendingAutosaveAfterCompositionRef.current = true;
        return;
      }
      pendingAutosaveAfterCompositionRef.current = false;
      if (!hasUnsavedChanges()) {
        return;
      }
      if (performSaveRef.current) {
        performSaveRef.current({ silent: true }).catch(() => {});
      }
    },
    [clearAutosaveTimers, hasUnsavedChanges, isCompositionActive]
  );

  triggerAutosaveNowRef.current = triggerAutosaveNow;

  // Handle switching between tasks: clear timers, reset spinner/status, and chain any dirty flush cleanly
  useEffect(() => {
    clearAutosaveTimers();
    clearCompositionSettleTimer();
    setIsRefreshing(false);
    saveStatusStore.setState({ saveStatus: "idle", lastSavedAt: null });

    const pendingFlush = pendingSwitchFlushRef.current;
    pendingSwitchFlushRef.current = null;
    if (!pendingFlush || !pendingFlush.element) {
      return;
    }

    const { type, element: prevEl, details: prevDetails, initialTitle: prevInitialTitle, afterPromise } =
      pendingFlush;
    const detailsJson = JSON.stringify(prevDetails);
    const nameToSave = resolveNameForSave(prevEl, prevDetails, prevInitialTitle);

    if (type === "update" && prevEl.elementId != null) {
      const runUpdate = () =>
        Promise.resolve(
          apiService.updateElement(prevEl.parentId, prevEl.elementId, nameToSave, detailsJson, {
            silent: true,
          })
        )
          .then(() => {
            if (onElementSavedRef.current) {
              onElementSavedRef.current(
                prevEl.elementId,
                { name: nameToSave, details: detailsJson, detailsType: "Slate" },
                { silent: true }
              );
            }
          })
          .catch(() => {});

      if (afterPromise) {
        Promise.resolve(afterPromise)
          .catch(() => {})
          .then(runUpdate);
      } else {
        runUpdate();
      }
    } else if (type === "postAddUpdate" && afterPromise) {
      Promise.resolve(afterPromise)
        .then((newId) => {
          if (newId === null || newId === undefined) return undefined;
          return Promise.resolve(
            apiService.updateElement(prevEl.parentId, newId, nameToSave, detailsJson, {
              silent: true,
            })
          )
            .then(() => {
              if (onElementSavedRef.current) {
                onElementSavedRef.current(
                  newId,
                  { name: nameToSave, details: detailsJson, detailsType: "Slate" },
                  { silent: true }
                );
              }
            });
        })
        .catch(() => {});
    }
  }, [sessionKey, clearAutosaveTimers, clearCompositionSettleTimer, saveStatusStore]);

  // Immediately auto-save brand-new tasks (flagged autoCreate) once per session (StrictMode-safe)
  useEffect(() => {
    if (
      selectedElement?.autoCreate &&
      selectedElement?.elementId == null &&
      sessionKey != null &&
      autoCreatedSessionRef.current !== sessionKey
    ) {
      autoCreatedSessionRef.current = sessionKey;
      if (performSaveRef.current) {
        performSaveRef.current({ silent: true }).catch(() => {});
      }
    }
  }, [selectedElement?.autoCreate, selectedElement?.elementId, sessionKey]);

  // Reload PlateEditor cleanly when top-bar Refresh updated the selected task from server (only if not dirty)
  useEffect(() => {
    if (treeRefreshNonce === lastTreeRefreshNonceRef.current) return;
    lastTreeRefreshNonceRef.current = treeRefreshNonce;
    if (!selectedElement || selectedElement.elementId == null) return;
    if (hasUnsavedChanges() || isCurrentSessionInFlight() || isCompositionActive()) return;

    const freshDetails = parseElementDetails(selectedElement);
    const freshSig = computeDetailsSignature(freshDetails);
    if (freshSig !== lastSavedSignatureRef.current) {
      sessionGenerationRef.current += 1;
      detailsRef.current = freshDetails;
      initialTitleTextRef.current = extractTitleText(freshDetails);
      lastSavedSignatureRef.current = freshSig;
      saveStatusStore.setState({ saveStatus: "idle", lastSavedAt: null });
      setRefreshNonce((v) => v + 1);
    }
  }, [
    treeRefreshNonce,
    selectedElement,
    hasUnsavedChanges,
    isCurrentSessionInFlight,
    isCompositionActive,
    saveStatusStore,
  ]);

  // Unmount cleanup & flush (deduplicated/chained with any in-flight save)
  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
      clearAutosaveTimers();
      clearCompositionSettleTimer();
      const currentEl = elementRef.current;
      if (!currentEl) return;

      const liveDetails = detailsRef.current;
      const liveSig = computeDetailsSignature(liveDetails);
      const detailsJson = JSON.stringify(liveDetails);
      const nameToSave = resolveNameForSave(currentEl, liveDetails, initialTitleTextRef.current);
      const currentFlight =
        inFlightSaveRef.current && inFlightSaveRef.current.sessionKey === activeSessionKeyRef.current
          ? inFlightSaveRef.current
          : null;

      if (currentEl.elementId != null) {
        if (currentFlight) {
          if (liveSig !== currentFlight.savingSignature) {
            Promise.resolve(currentFlight.promise)
              .catch(() => {})
              .then(() =>
                apiService.updateElement(
                  currentEl.parentId,
                  currentEl.elementId,
                  nameToSave,
                  detailsJson,
                  { silent: true }
                )
              )
              .catch(() => {});
          }
        } else if (liveSig !== lastSavedSignatureRef.current) {
          Promise.resolve(
            apiService.updateElement(currentEl.parentId, currentEl.elementId, nameToSave, detailsJson, {
              silent: true,
            })
          ).catch(() => {});
        }
      } else if (currentFlight && currentFlight.isAdd && liveSig !== currentFlight.savingSignature) {
        Promise.resolve(currentFlight.promise)
          .then((newId) => {
            if (newId === null || newId === undefined) return undefined;
            return apiService.updateElement(currentEl.parentId, newId, nameToSave, detailsJson, {
              silent: true,
            });
          })
          .catch(() => {});
      }
    };
  }, [clearAutosaveTimers, clearCompositionSettleTimer]);

  // Ctrl+S / Cmd+S shortcut
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key || "").toLowerCase() === "s") {
        if (!elementRef.current) return;
        e.preventDefault();
        if (performSaveRef.current) {
          performSaveRef.current({ silent: false }).catch(() => {});
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Flush pending autosave on tab hide / pagehide and warn on beforeunload if dirty/saving/error
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden" && triggerAutosaveNowRef.current) {
        triggerAutosaveNowRef.current({ forceDuringComposition: true });
      }
    };
    const handlePageHide = () => {
      if (triggerAutosaveNowRef.current) {
        triggerAutosaveNowRef.current({ forceDuringComposition: true });
      }
    };
    const handleBeforeUnload = (e) => {
      const currentSaveStatus = saveStatusStore.getState().saveStatus;
      if (
        inFlightSaveRef.current ||
        currentSaveStatus === "dirty" ||
        currentSaveStatus === "saving" ||
        currentSaveStatus === "error"
      ) {
        if (triggerAutosaveNowRef.current) {
          triggerAutosaveNowRef.current({ forceDuringComposition: true });
        }
        e.preventDefault();
        e.returnValue = "";
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [saveStatusStore]);

  const handleCompositionStart = useCallback(() => {
    isComposingRef.current = true;
    compositionActivityAtRef.current = Date.now();
    clearCompositionSettleTimer();
  }, [clearCompositionSettleTimer]);

  const handleCompositionUpdate = useCallback(() => {
    isComposingRef.current = true;
    compositionActivityAtRef.current = Date.now();
    clearCompositionSettleTimer();
  }, [clearCompositionSettleTimer]);

  const handleCompositionEnd = useCallback(() => {
    isComposingRef.current = false;
    clearCompositionSettleTimer();
    if (pendingAutosaveAfterCompositionRef.current) {
      compositionSettleTimerRef.current = setTimeout(() => {
        compositionSettleTimerRef.current = null;
        if (!isCompositionActive() && pendingAutosaveAfterCompositionRef.current) {
          pendingAutosaveAfterCompositionRef.current = false;
          if (triggerAutosaveNowRef.current) {
            triggerAutosaveNowRef.current();
          }
        }
      }, COMPOSITION_SETTLE_DELAY_MS);
    }
  }, [clearCompositionSettleTimer, isCompositionActive]);

  const handlePlateChanged = useCallback(
    (nextValue) => {
      detailsRef.current = nextValue;
      const nextSignature = computeDetailsSignature(nextValue);
      if (nextSignature !== lastSavedSignatureRef.current) {
        scheduleAutosave();
      }
    },
    [scheduleAutosave]
  );

  const handleManualSave = () => {
    performSave({ silent: false }).catch(() => {});
  };

  const handleRefreshTask = async () => {
    const currentEl = elementRef.current || selectedElement;
    const targetElementId = currentEl?.elementId;
    if (targetElementId == null || isRefreshing) {
      return;
    }

    if (hasUnsavedChanges() || isCurrentSessionInFlight()) {
      const confirmed =
        typeof window !== "undefined" && typeof window.confirm === "function"
          ? window.confirm(
              "You have unsaved changes in this task. Refreshing from the server will overwrite them. Continue?"
            )
          : true;
      if (!confirmed) {
        return;
      }
    }

    const requestSessionKey = activeSessionKeyRef.current;
    const requestId = ++refreshRequestIdRef.current;
    clearAutosaveTimers();
    clearCompositionSettleTimer();
    isComposingRef.current = false;
    pendingAutosaveAfterCompositionRef.current = false;
    pendingAutosaveAfterFlightRef.current = false;

    setIsRefreshing(true);
    try {
      const fetched = await apiService.getElement(targetElementId);
      if (
        isUnmountedRef.current ||
        activeSessionKeyRef.current !== requestSessionKey ||
        refreshRequestIdRef.current !== requestId
      ) {
        return;
      }
      if (!fetched || fetched.elementId == null) {
        statusService.warn("Task not found on server.");
        return;
      }

      // Bump generation so any pre-refresh in-flight save is fenced off permanently
      sessionGenerationRef.current += 1;

      const freshDetails = parseElementDetails(fetched);
      detailsRef.current = freshDetails;
      initialTitleTextRef.current = extractTitleText(freshDetails);
      lastSavedSignatureRef.current = computeDetailsSignature(freshDetails);
      elementRef.current = {
        ...elementRef.current,
        ...fetched,
      };
      saveStatusStore.setState({ saveStatus: "idle", lastSavedAt: null });
      setRefreshNonce((v) => v + 1);

      if (onElementRefreshedRef.current) {
        onElementRefreshedRef.current(fetched);
      } else if (onChangeRef.current) {
        if (fetched.name !== undefined) {
          onChangeRef.current("name", fetched.name);
        }
        if (fetched.details !== undefined) {
          onChangeRef.current("details", fetched.details);
        }
      }
    } catch (err) {
      console.error("Failed to refresh task:", err);
    } finally {
      if (!isUnmountedRef.current && refreshRequestIdRef.current === requestId) {
        setIsRefreshing(false);
      }
    }
  };

  const startElement = () => {
    if (onChange) {
      onChange("status", "InProgress");
    }
    apiService.start(selectedElement.elementId);
  };

  const switchChanged = async () => {
    if (selectedElement.type === "TaskBag") {
      let result = await apiService.changeType(selectedElement.elementId, "Task");
      if (result && onChange) {
        onChange("type", "Task");
      }
    } else {
      let result = await apiService.changeType(selectedElement.elementId, "TaskBag");
      if (result && onChange) {
        onChange("type", "TaskBag");
      }
    }
  };

  const handleOpenInboxDialog = () => {
    setInboxNameInput(selectedElement?.inboxName || "");
    setInboxDialogOpen(true);
  };

  const handleCloseInboxDialog = () => {
    setInboxDialogOpen(false);
  };

  const handleSaveInboxName = async () => {
    const trimmed = inboxNameInput.trim();
    const targetId = elementRef.current?.elementId ?? selectedElement?.elementId;
    if (targetId !== null && targetId !== undefined) {
      if (trimmed) {
        await apiService.setInboxName(targetId, trimmed);
        if (onChange) onChange("inboxName", trimmed);
      } else {
        await apiService.clearInboxName(targetId);
        if (onChange) onChange("inboxName", null);
      }
    } else if (onChange) {
      onChange("inboxName", trimmed || null);
    }
    setInboxDialogOpen(false);
  };

  const handleClearInboxName = async () => {
    const targetId = elementRef.current?.elementId ?? selectedElement?.elementId;
    if (targetId !== null && targetId !== undefined) {
      await apiService.clearInboxName(targetId);
    }
    if (onChange) onChange("inboxName", null);
    setInboxNameInput("");
    setInboxDialogOpen(false);
  };

  const editorKey = sessionKey != null ? `${sessionKey}-${refreshNonce}` : "none";
  const editorInitialRef = useRef({ key: null, value: DEFAULT_TASK_DETAILS });
  if (editorInitialRef.current.key !== editorKey) {
    editorInitialRef.current = {
      key: editorKey,
      value: detailsRef.current || DEFAULT_TASK_DETAILS,
    };
  }

  const isRootNode = Boolean(
    isRoot || selectedElement?.type === "User" || selectedElement?.parentId === null
  );
  const isBagNode = selectedElement?.type === "TaskBag" || selectedElement?.type === "User";
  const createdDateLabel = formatHeaderDate(selectedElement?.created || selectedElement?.Created);
  const displayElementId = elementRef.current?.elementId ?? selectedElement?.elementId;
  const hasSavedElementId = displayElementId != null;

  if (selectedElement != null) {
    return (
      <div className="itemDetails sticky-inner">
        <div className="task-details-card">
          <div className="task-card-header">
            <div className="task-card-header-left">
              {onBack && (
                <Button
                  variant="outlined"
                  size="small"
                  onClick={onBack}
                  className="back-btn"
                >
                  ← Tasks
                </Button>
              )}

              {selectedElement?.status && (
                <span className={`status-badge status-${selectedElement.status.toLowerCase()}`}>
                  {selectedElement.status}
                </span>
              )}

              <FormControlLabel
                control={<Switch size="small" color="primary" />}
                label="Bag"
                className="bag-switch"
                checked={selectedElement.type === "TaskBag" || selectedElement.type === "User"}
                onChange={switchChanged}
              />

              <Button
                variant="outlined"
                size="small"
                startIcon={<MdInbox size={14} />}
                onClick={handleOpenInboxDialog}
                className="inbox-name-btn"
              >
                {selectedElement.inboxName ? selectedElement.inboxName : "Set inbox name"}
              </Button>
            </div>

            <div className="task-card-header-right">
              {displayElementId != null && (
                <span
                  className="task-card-id"
                  data-testid="task-card-id"
                  title={`ID: ${displayElementId}`}
                >
                  #{displayElementId}
                </span>
              )}
              {createdDateLabel && (
                <span className="task-card-date" title={`Created: ${createdDateLabel}`}>
                  {createdDateLabel}
                </span>
              )}
              <SaveStatusBadge statusStore={saveStatusStore} />
            </div>
          </div>

          <PlateEditor
            editorKey={editorKey}
            content={editorInitialRef.current.value}
            contentChanged={handlePlateChanged}
            onCompositionStart={handleCompositionStart}
            onCompositionUpdate={handleCompositionUpdate}
            onCompositionEnd={handleCompositionEnd}
            showDebug={showDebug}
          />

          <div className="itemDetails-actions" data-testid="item-details-actions">
            <Button
              variant="contained"
              color="primary"
              size="small"
              startIcon={<MdSave size={15} />}
              onClick={handleManualSave}
              className="action-btn action-btn-save"
            >
              Save
            </Button>
            <Button
              variant="outlined"
              size="small"
              data-testid="refresh-task-button"
              startIcon={
                isRefreshing ? (
                  <CircularProgress size={14} color="inherit" />
                ) : (
                  <MdRefresh size={16} />
                )
              }
              disabled={!hasSavedElementId || isRefreshing}
              onClick={handleRefreshTask}
              title={
                hasSavedElementId
                  ? "Refresh task from server"
                  : "Save the task first to refresh it"
              }
              className="action-btn action-btn-refresh"
            >
              Refresh
            </Button>
            <Button
              variant="outlined"
              size="small"
              startIcon={<MdPlayArrow size={16} />}
              disabled={!finishAction}
              onClick={startElement}
              className="action-btn action-btn-start"
            >
              Start
            </Button>
            <Button
              variant="outlined"
              size="small"
              startIcon={<MdCheckCircleOutline size={15} />}
              disabled={!finishAction || isRootNode}
              onClick={finishAction}
              className="action-btn action-btn-finish"
            >
              Finish
            </Button>
            <Button
              variant="outlined"
              size="small"
              startIcon={<MdUndo size={15} />}
              disabled={!unDoneAction}
              onClick={unDoneAction}
              className="action-btn action-btn-undone"
            >
              Undone
            </Button>
          </div>
        </div>

        {isBagNode && selectedElement.elementId !== null && selectedElement.elementId !== undefined && (
          <BagCharts bagElement={selectedElement} treeVersion={treeVersion} />
        )}

        <Dialog open={inboxDialogOpen} onClose={handleCloseInboxDialog} maxWidth="xs" fullWidth>
          <DialogTitle>Set Inbox Name</DialogTitle>
          <DialogContent>
            <TextField
              autoFocus
              margin="dense"
              label="Inbox Name"
              type="text"
              fullWidth
              variant="outlined"
              value={inboxNameInput}
              onChange={(e) => setInboxNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  handleSaveInboxName();
                }
              }}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={handleClearInboxName} color="error">
              Clear
            </Button>
            <Button onClick={handleCloseInboxDialog}>Cancel</Button>
            <Button onClick={handleSaveInboxName} variant="contained" color="primary">
              Save
            </Button>
          </DialogActions>
        </Dialog>
      </div>
    );
  } else {
    return <div>Select element to see details</div>;
  }
}
