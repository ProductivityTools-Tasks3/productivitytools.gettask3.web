import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import ItemDetails, {
  AUTOSAVE_DEBOUNCE_MS,
  COMPOSITION_SETTLE_DELAY_MS,
} from "../index";
import apiService from "../../../services/apiService";

let plateRenderCount = 0;
let plateMountCount = 0;
let latestPlateProps = null;

jest.mock("../../PlateEditor", () => {
  const ReactActual = require("react");
  const MockPlateInner = ({ editorKey, content, contentChanged, onCompositionStart, onCompositionUpdate, onCompositionEnd }) => {
    ReactActual.useEffect(() => {
      plateMountCount += 1;
    }, [editorKey]);
    plateRenderCount += 1;
    latestPlateProps = {
      editorKey,
      content,
      contentChanged,
      onCompositionStart,
      onCompositionUpdate,
      onCompositionEnd,
    };
    const title = content?.[0]?.children?.[0]?.text || "";
    const body = content?.[1]?.children?.[0]?.text || "";
    return (
      <div data-testid="mock-plate-editor" data-editor-key={editorKey}>
        <span>{title}</span>
        <span>{body}</span>
      </div>
    );
  };
  return ReactActual.memo(MockPlateInner);
});

jest.mock("../../../services/apiService", () => ({
  updateElement: jest.fn(),
  addElement: jest.fn(),
  getElement: jest.fn(),
  start: jest.fn().mockResolvedValue({}),
  changeType: jest.fn().mockResolvedValue(true),
  setInboxName: jest.fn().mockResolvedValue({}),
  clearInboxName: jest.fn().mockResolvedValue({}),
  getLast7DaysTree: jest.fn().mockResolvedValue(null),
}));

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe("ItemDetails autosave, zero-remount stylus safety, and Refresh", () => {
  const makeTask = (overrides = {}) => ({
    elementId: 10,
    parentId: 1,
    name: "Task 10",
    type: "Task",
    status: "New",
    created: "2026-12-14T10:00:00",
    inboxName: null,
    details: JSON.stringify([
      { type: "title", children: [{ text: "Task 10" }] },
      { type: "p", children: [{ text: "Initial body" }] },
    ]),
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    plateRenderCount = 0;
    plateMountCount = 0;
    latestPlateProps = null;
    apiService.updateElement.mockResolvedValue({});
    apiService.addElement.mockResolvedValue(777);
    apiService.getElement.mockResolvedValue(null);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("debounces autosave by 2s, ignores cursor-only changes, displays (last saved HH:mm:ss) next to date, and causes 0 PlateEditor re-renders", async () => {
    const onElementSaved = jest.fn();
    const task = makeTask();

    render(
      <ItemDetails
        selectedElement={task}
        onChange={jest.fn()}
        onElementSaved={onElementSaved}
      />
    );

    expect(plateMountCount).toBe(1);
    expect(plateRenderCount).toBe(1);
    expect(screen.queryByTestId("task-save-status")).not.toBeInTheDocument();

    // Cursor/selection-only onChange with identical AST must NOT schedule autosave or re-render Plate
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Initial body" }] },
      ]);
    });
    expect(screen.queryByTestId("task-save-status")).not.toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(apiService.updateElement).not.toHaveBeenCalled();
    expect(plateRenderCount).toBe(1);

    // Real edit -> shows (unsaved...) without re-rendering PlateEditor
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Edited body 1" }] },
      ]);
    });
    expect(screen.getByTestId("task-save-status")).toHaveTextContent("(unsaved...)");
    expect(plateRenderCount).toBe(1);

    // Continued typing at 1500ms resets the 2000ms debounce timer
    act(() => {
      jest.advanceTimersByTime(1500);
    });
    expect(apiService.updateElement).not.toHaveBeenCalled();

    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Edited body 2" }] },
      ]);
    });
    act(() => {
      jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS - 1);
    });
    expect(apiService.updateElement).not.toHaveBeenCalled();

    // Hitting 2000ms triggers silent autosave
    await act(async () => {
      jest.advanceTimersByTime(1);
      await flushMicrotasks();
    });

    expect(apiService.updateElement).toHaveBeenCalledTimes(1);
    expect(apiService.updateElement).toHaveBeenCalledWith(
      1,
      10,
      "Task 10",
      expect.stringContaining("Edited body 2"),
      { silent: true }
    );
    expect(onElementSaved).toHaveBeenCalledWith(
      10,
      expect.objectContaining({
        name: "Task 10",
        details: expect.stringContaining("Edited body 2"),
      }),
      { silent: true }
    );

    const statusBadge = screen.getByTestId("task-save-status");
    expect(statusBadge.textContent).toMatch(/^\(last saved \d{2}:\d{2}:\d{2}\)$/);
    expect(statusBadge.closest(".task-card-header-right")).toContainElement(
      screen.getByText("2026-12-14")
    );
    // CRITICAL (a760887): Zero extra PlateEditor renders or remounts throughout typing + autosave!
    expect(plateMountCount).toBe(1);
    expect(plateRenderCount).toBe(1);
  });

  it("auto-saves brand-new tasks immediately once without remounting PlateEditor on null -> id transition", async () => {
    const saveNewElement = jest.fn();
    const newTask = {
      _clientInstanceId: "new-1",
      autoCreate: true,
      elementId: null,
      parentId: 5,
      name: "Task name",
      type: 2,
      status: "New",
      created: "2026-12-14T10:00:00",
      details: JSON.stringify([
        { type: "title", children: [{ text: "Task name" }] },
        { type: "p", children: [{ text: "" }] },
      ]),
    };

    let resolveAdd;
    apiService.addElement.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAdd = resolve;
        })
    );

    const { rerender } = render(
      <ItemDetails
        selectedElement={newTask}
        onChange={jest.fn()}
        saveNewElement={saveNewElement}
      />
    );

    expect(apiService.addElement).toHaveBeenCalledTimes(1);
    expect(apiService.addElement).toHaveBeenCalledWith(
      5,
      "Task name",
      expect.stringContaining("Task name"),
      { silent: true }
    );
    // Refresh button disabled while unsaved
    expect(screen.getByTestId("refresh-task-button")).toBeDisabled();
    expect(plateMountCount).toBe(1);

    // Resolve addElement -> Console transitions newElement (null) -> selectedElement (777) keeping _clientInstanceId
    await act(async () => {
      resolveAdd(777);
      await flushMicrotasks();
    });

    expect(saveNewElement).toHaveBeenCalledWith(
      777,
      expect.stringContaining("Task name"),
      "Task name",
      "new-1",
      expect.objectContaining({ _clientInstanceId: "new-1", parentId: 5 }),
      true
    );

    rerender(
      <ItemDetails
        selectedElement={{ ...newTask, elementId: 777, autoCreate: false }}
        onChange={jest.fn()}
        saveNewElement={saveNewElement}
      />
    );

    // Zero remount of PlateEditor on null -> 777 transition, and no second addElement call!
    expect(plateMountCount).toBe(1);
    expect(apiService.addElement).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("refresh-task-button")).not.toBeDisabled();

    // Subsequent edit triggers updateElement (not addElement)
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "My real task" }] },
        { type: "p", children: [{ text: "Details" }] },
      ]);
    });
    await act(async () => {
      jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
      await flushMicrotasks();
    });

    expect(apiService.addElement).toHaveBeenCalledTimes(1);
    expect(apiService.updateElement).toHaveBeenCalledWith(
      5,
      777,
      "My real task",
      expect.stringContaining("My real task"),
      { silent: true }
    );
  });

  it("queues a follow-up autosave if the user keeps typing while a save is already in flight", async () => {
    let resolveFirstSave;
    apiService.updateElement
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstSave = resolve;
          })
      )
      .mockResolvedValueOnce({});

    render(<ItemDetails selectedElement={makeTask()} onChange={jest.fn()} />);

    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "First edit" }] },
      ]);
    });
    act(() => {
      jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
    });
    expect(apiService.updateElement).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("task-save-status")).toHaveTextContent("(saving...)");

    // User types while first request is still in flight
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Second edit during flight" }] },
      ]);
    });

    // Resolve first save -> follow-up autosave immediately persists second edit
    await act(async () => {
      resolveFirstSave({});
      await flushMicrotasks();
    });

    expect(apiService.updateElement).toHaveBeenCalledTimes(2);
    expect(apiService.updateElement).toHaveBeenNthCalledWith(
      2,
      1,
      10,
      "Task 10",
      expect.stringContaining("Second edit during flight"),
      { silent: true }
    );
    expect(screen.getByTestId("task-save-status").textContent).toMatch(/^\(last saved /);
  });

  it("defers autosave during IME/stylus composition and flushes 150ms after compositionEnd", async () => {
    render(<ItemDetails selectedElement={makeTask()} onChange={jest.fn()} />);

    act(() => {
      latestPlateProps.onCompositionStart();
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Stylus word" }] },
      ]);
    });

    // Even after 2000ms debounce, autosave must NOT fire while composing
    await act(async () => {
      jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
      await flushMicrotasks();
    });
    expect(apiService.updateElement).not.toHaveBeenCalled();

    // End composition -> waits COMPOSITION_SETTLE_DELAY_MS (150ms) then saves
    act(() => {
      latestPlateProps.onCompositionEnd();
    });
    await act(async () => {
      jest.advanceTimersByTime(COMPOSITION_SETTLE_DELAY_MS - 1);
      await flushMicrotasks();
    });
    expect(apiService.updateElement).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
      await flushMicrotasks();
    });
    expect(apiService.updateElement).toHaveBeenCalledTimes(1);
    expect(apiService.updateElement).toHaveBeenCalledWith(
      1,
      10,
      "Task 10",
      expect.stringContaining("Stylus word"),
      { silent: true }
    );
  });

  it("manual Save cancels pending debounce timer and prevents duplicate saves", async () => {
    render(<ItemDetails selectedElement={makeTask()} onChange={jest.fn()} />);

    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Manual save text" }] },
      ]);
    });
    act(() => {
      jest.advanceTimersByTime(500);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await flushMicrotasks();
    });

    expect(apiService.updateElement).toHaveBeenCalledTimes(1);
    expect(apiService.updateElement).toHaveBeenCalledWith(
      1,
      10,
      "Task 10",
      expect.stringContaining("Manual save text")
    );

    // Advancing past the original debounce window must NOT trigger a second save
    await act(async () => {
      jest.advanceTimersByTime(5000);
      await flushMicrotasks();
    });
    expect(apiService.updateElement).toHaveBeenCalledTimes(1);
  });

  it("flushes dirty edits to the previous task ID on task switch and never overwrites the newly selected task", async () => {
    const task10 = makeTask({ elementId: 10, name: "Task 10" });
    const task20 = makeTask({
      elementId: 20,
      name: "Task 20",
      details: JSON.stringify([
        { type: "title", children: [{ text: "Task 20" }] },
        { type: "p", children: [{ text: "Task 20 body" }] },
      ]),
    });

    const { rerender } = render(
      <ItemDetails selectedElement={task10} onChange={jest.fn()} />
    );

    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Task 10 unsaved edit" }] },
      ]);
    });

    // Switch to Task 20 before 2s debounce completes
    await act(async () => {
      rerender(<ItemDetails selectedElement={task20} onChange={jest.fn()} />);
      await flushMicrotasks();
    });

    // Task 10 flushed safely to elementId 10
    expect(apiService.updateElement).toHaveBeenCalledTimes(1);
    expect(apiService.updateElement).toHaveBeenCalledWith(
      1,
      10,
      "Task 10",
      expect.stringContaining("Task 10 unsaved edit"),
      { silent: true }
    );
    // Task 20 is displayed cleanly with idle status
    expect(screen.getByText("Task 20 body")).toBeInTheDocument();
    expect(screen.queryByTestId("task-save-status")).not.toBeInTheDocument();

    // Advancing timers must NOT trigger any write to Task 20
    await act(async () => {
      jest.advanceTimersByTime(5000);
      await flushMicrotasks();
    });
    expect(apiService.updateElement).toHaveBeenCalledTimes(1);
  });

  it("Refresh button fetches fresh server task, reloads PlateEditor, updates parent, and confirms when dirty", async () => {
    const onElementRefreshed = jest.fn();
    const fetchedTask = makeTask({
      name: "Server Updated Title",
      status: "InProgress",
      details: JSON.stringify([
        { type: "title", children: [{ text: "Server Updated Title" }] },
        { type: "p", children: [{ text: "Updated via MCP" }] },
      ]),
    });

    let resolveGet;
    apiService.getElement.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveGet = resolve;
        })
    );

    render(
      <ItemDetails
        selectedElement={makeTask()}
        onChange={jest.fn()}
        onElementRefreshed={onElementRefreshed}
      />
    );

    const refreshBtn = screen.getByTestId("refresh-task-button");
    expect(refreshBtn).not.toBeDisabled();
    expect(plateMountCount).toBe(1);

    // Click Refresh -> disables while fetching
    fireEvent.click(refreshBtn);
    expect(refreshBtn).toBeDisabled();
    expect(apiService.getElement).toHaveBeenCalledWith(10);

    await act(async () => {
      resolveGet(fetchedTask);
      await flushMicrotasks();
    });

    expect(refreshBtn).not.toBeDisabled();
    expect(onElementRefreshed).toHaveBeenCalledWith(fetchedTask);
    expect(screen.getByText("Updated via MCP")).toBeInTheDocument();
    // Explicit Refresh bumped editorKey so PlateEditor remounted with fresh server content
    expect(plateMountCount).toBe(2);

    // Dirty guard: edit task, click Refresh -> cancel confirm aborts fetch
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Server Updated Title" }] },
        { type: "p", children: [{ text: "Local dirty text" }] },
      ]);
    });

    const confirmSpy = jest.spyOn(window, "confirm").mockReturnValueOnce(false);
    fireEvent.click(refreshBtn);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(apiService.getElement).toHaveBeenCalledTimes(1);

    // Confirming overwrite cancels debounce and fetches from server
    confirmSpy.mockReturnValueOnce(true);
    apiService.getElement.mockResolvedValueOnce(fetchedTask);
    await act(async () => {
      fireEvent.click(refreshBtn);
      await flushMicrotasks();
    });

    expect(apiService.getElement).toHaveBeenCalledTimes(2);
    expect(plateMountCount).toBe(3);

    // Pending debounce was cancelled so advancing timers must NOT overwrite server content
    await act(async () => {
      jest.advanceTimersByTime(5000);
      await flushMicrotasks();
    });
    expect(apiService.updateElement).not.toHaveBeenCalled();

    confirmSpy.mockRestore();
  });

  it("does not strand Task B autosave or duplicate Task A save when switching while Task A save is in flight", async () => {
    let resolveTaskASave;
    apiService.updateElement
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveTaskASave = resolve;
          })
      )
      .mockResolvedValueOnce({});

    const task10 = makeTask({ elementId: 10, name: "Task 10" });
    const task20 = makeTask({
      elementId: 20,
      name: "Task 20",
      details: JSON.stringify([
        { type: "title", children: [{ text: "Task 20" }] },
        { type: "p", children: [{ text: "Task 20 initial" }] },
      ]),
    });

    const { rerender } = render(
      <ItemDetails selectedElement={task10} onChange={jest.fn()} />
    );

    // Trigger Task A autosave and keep it in flight
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Task 10 edit 1" }] },
      ]);
    });
    act(() => {
      jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
    });
    expect(apiService.updateElement).toHaveBeenCalledTimes(1);

    // Switch to Task B while Task A save is still in flight — must NOT fire duplicate Task A save
    rerender(<ItemDetails selectedElement={task20} onChange={jest.fn()} />);
    expect(apiService.updateElement).toHaveBeenCalledTimes(1);

    // Type into Task B BEFORE Task A save resolves
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 20" }] },
        { type: "p", children: [{ text: "Task 20 edit" }] },
      ]);
    });
    expect(screen.getByTestId("task-save-status")).toHaveTextContent("(unsaved...)");

    // Resolve Task A's stale save — Task B must still flush cleanly after its 2s debounce
    await act(async () => {
      resolveTaskASave({});
      await flushMicrotasks();
    });
    await act(async () => {
      jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
      await flushMicrotasks();
    });

    expect(apiService.updateElement).toHaveBeenCalledTimes(2);
    expect(apiService.updateElement).toHaveBeenNthCalledWith(
      2,
      1,
      20,
      "Task 20",
      expect.stringContaining("Task 20 edit"),
      { silent: true }
    );
    expect(screen.getByTestId("task-save-status").textContent).toMatch(/^\(last saved /);
  });

  it("chains Task A follow-up switch-flush strictly after in-flight Edit 1 settles", async () => {
    let resolveEdit1;
    apiService.updateElement
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveEdit1 = resolve;
          })
      )
      .mockResolvedValueOnce({});

    const task10 = makeTask({ elementId: 10, name: "Task 10" });
    const task20 = makeTask({ elementId: 20, name: "Task 20" });

    const { rerender } = render(
      <ItemDetails selectedElement={task10} onChange={jest.fn()} />
    );

    // Start Edit 1 in flight
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Edit 1" }] },
      ]);
    });
    act(() => {
      jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
    });
    expect(apiService.updateElement).toHaveBeenCalledTimes(1);

    // Type Edit 2 while Edit 1 is still in flight, then switch to Task 20
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Edit 2" }] },
      ]);
    });
    rerender(<ItemDetails selectedElement={task20} onChange={jest.fn()} />);

    // Edit 2 must NOT race concurrently before Edit 1 settles
    expect(apiService.updateElement).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveEdit1({});
      await flushMicrotasks();
    });

    expect(apiService.updateElement).toHaveBeenCalledTimes(2);
    expect(apiService.updateElement).toHaveBeenNthCalledWith(
      2,
      1,
      10,
      "Task 10",
      expect.stringContaining("Edit 2"),
      { silent: true }
    );
  });

  it("fences off stale pre-refresh in-flight save and clears Refresh spinner on task switch", async () => {
    let resolveStaleSave;
    apiService.updateElement.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStaleSave = resolve;
        })
    );

    const onElementSaved = jest.fn();
    const onElementRefreshed = jest.fn();
    const serverFreshTask = makeTask({
      elementId: 10,
      name: "Server Fresh",
      details: JSON.stringify([
        { type: "title", children: [{ text: "Server Fresh" }] },
        { type: "p", children: [{ text: "Fresh from server" }] },
      ]),
    });
    apiService.getElement.mockResolvedValueOnce(serverFreshTask);

    const confirmSpy = jest.spyOn(window, "confirm").mockReturnValue(true);

    const { rerender } = render(
      <ItemDetails
        selectedElement={makeTask({ elementId: 10 })}
        onChange={jest.fn()}
        onElementSaved={onElementSaved}
        onElementRefreshed={onElementRefreshed}
      />
    );

    // Kick off in-flight save on Task 10
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Task 10" }] },
        { type: "p", children: [{ text: "Stale local edit" }] },
      ]);
    });
    act(() => {
      jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
    });
    expect(apiService.updateElement).toHaveBeenCalledTimes(1);

    // Click Refresh while stale save is still in flight -> fresh server data arrives first
    await act(async () => {
      fireEvent.click(screen.getByTestId("refresh-task-button"));
      await flushMicrotasks();
    });
    expect(screen.getByText("Fresh from server")).toBeInTheDocument();
    expect(onElementRefreshed).toHaveBeenCalledWith(serverFreshTask);

    // Now the older pre-refresh save resolves late — MUST be ignored completely
    await act(async () => {
      resolveStaleSave({});
      await flushMicrotasks();
    });
    expect(onElementSaved).not.toHaveBeenCalled();
    expect(screen.queryByTestId("task-save-status")).not.toBeInTheDocument();
    expect(screen.getByText("Fresh from server")).toBeInTheDocument();

    // Switching tasks mid-Refresh must immediately clear spinner for the new task
    let resolveSlowRefresh;
    apiService.getElement.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSlowRefresh = resolve;
        })
    );
    fireEvent.click(screen.getByTestId("refresh-task-button"));
    expect(screen.getByTestId("refresh-task-button")).toBeDisabled();

    const task20 = makeTask({
      elementId: 20,
      name: "Task 20",
      details: JSON.stringify([
        { type: "title", children: [{ text: "Task 20" }] },
        { type: "p", children: [{ text: "Task 20 clean body" }] },
      ]),
    });
    rerender(
      <ItemDetails
        selectedElement={task20}
        onChange={jest.fn()}
        onElementSaved={onElementSaved}
        onElementRefreshed={onElementRefreshed}
      />
    );
    expect(screen.getByTestId("refresh-task-button")).not.toBeDisabled();

    // Resolving Task 10's stale refresh must NOT clobber Task 20
    await act(async () => {
      resolveSlowRefresh(serverFreshTask);
      await flushMicrotasks();
    });
    expect(screen.getByText("Task 20 clean body")).toBeInTheDocument();
    expect(onElementRefreshed).toHaveBeenCalledTimes(1);

    confirmSpy.mockRestore();
  });

  it("chains follow-up updateElement and passes snapshot when switching away while autoCreate addElement is in flight", async () => {
    let resolveAdd;
    apiService.addElement.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAdd = resolve;
        })
    );
    const saveNewElement = jest.fn();
    const onElementSaved = jest.fn();

    const newTask = {
      _clientInstanceId: "new-99",
      autoCreate: true,
      elementId: null,
      parentId: 5,
      name: "Task name",
      type: 2,
      status: "New",
      details: JSON.stringify([
        { type: "title", children: [{ text: "Task name" }] },
        { type: "p", children: [{ text: "" }] },
      ]),
    };
    const existingTask20 = makeTask({ elementId: 20, name: "Task 20" });

    const { rerender } = render(
      <ItemDetails
        selectedElement={newTask}
        onChange={jest.fn()}
        onElementSaved={onElementSaved}
        saveNewElement={saveNewElement}
      />
    );

    expect(apiService.addElement).toHaveBeenCalledTimes(1);

    // User edits the brand-new task before addElement resolves, then switches to Task 20
    act(() => {
      latestPlateProps.contentChanged([
        { type: "title", children: [{ text: "Edited New Task" }] },
        { type: "p", children: [{ text: "Body typed before switch" }] },
      ]);
    });
    rerender(
      <ItemDetails
        selectedElement={existingTask20}
        onChange={jest.fn()}
        onElementSaved={onElementSaved}
        saveNewElement={saveNewElement}
      />
    );

    // Resolve addElement -> inserts into tree with shouldSelect=false AND chains updateElement with typed edits
    await act(async () => {
      resolveAdd(888);
      await flushMicrotasks();
    });

    expect(saveNewElement).toHaveBeenCalledWith(
      888,
      expect.stringContaining("Task name"),
      "Task name",
      "new-99",
      expect.objectContaining({ _clientInstanceId: "new-99", parentId: 5 }),
      false
    );
    expect(apiService.updateElement).toHaveBeenCalledWith(
      5,
      888,
      "Edited New Task",
      expect.stringContaining("Body typed before switch"),
      { silent: true }
    );
    expect(onElementSaved).toHaveBeenCalledWith(
      888,
      expect.objectContaining({
        name: "Edited New Task",
        details: expect.stringContaining("Body typed before switch"),
      }),
      { silent: true }
    );
  });
});
