import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Console from "../index";
import apiService from "../../../services/apiService";
import { signInWithGoogle, logout } from "../../../Session/firebase";
import { useAuth } from "../../../Session/AuthContext";

jest.mock("../../../services/apiService", () => ({
  GetTree: jest.fn(),
  getLast7DaysTree: jest.fn().mockResolvedValue(null),
  getElement: jest.fn().mockResolvedValue(null),
  updateElement: jest.fn().mockResolvedValue({}),
  addElement: jest.fn().mockResolvedValue(123),
  moveElement: jest.fn().mockResolvedValue({}),
  finish: jest.fn().mockResolvedValue({}),
  unDone: jest.fn().mockResolvedValue({}),
  start: jest.fn().mockResolvedValue({}),
  changeType: jest.fn().mockResolvedValue(true),
  setInboxName: jest.fn().mockResolvedValue({}),
  clearInboxName: jest.fn().mockResolvedValue({}),
}));

jest.mock("../../../Session/firebase", () => ({
  signInWithGoogle: jest.fn(),
  logout: jest.fn(),
}));

jest.mock("../../../Session/AuthContext", () => ({
  useAuth: jest.fn(),
}));

describe("Console top bar and inbox buttons", () => {
  const mockTree = {
    elementId: 1,
    name: "Root",
    status: "New",
    type: "TaskBag",
    inboxName: null,
    created: "2024-01-10T10:00:00",
    elements: [
      {
        elementId: 10,
        parentId: 1,
        name: "Work Folder",
        status: "New",
        type: "TaskBag",
        inboxName: null,
        created: "2024-02-20T12:30:00",
        elements: [
          {
            elementId: 101,
            parentId: 10,
            name: "Deep Inbox Task",
            status: "New",
            type: "Task",
            inboxName: "DeepInbox",
            created: "2024-03-05T09:15:00",
            elements: [],
          },
        ],
      },
      {
        elementId: 20,
        parentId: 1,
        name: "Personal Folder",
        status: "InProgress",
        type: "TaskBag",
        inboxName: null,
        created: "2024-04-12T16:45:00",
        elements: [
          {
            elementId: 201,
            parentId: 20,
            name: "Personal Child Task",
            status: "New",
            type: "Task",
            inboxName: "PersonalInbox",
            created: "2024-05-18T11:20:00",
            elements: [],
          },
        ],
      },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    window.history.pushState({}, "", "/");
    apiService.GetTree.mockResolvedValue(mockTree);
    apiService.addElement.mockResolvedValue(123);
    useAuth.mockReturnValue({ user: null, loading: false });
  });

  it("renders inbox buttons on the left and Login, Logout, and Refresh buttons on the right when logged out", async () => {
    render(<Console />);

    await waitFor(() => {
      expect(screen.getByText("DeepInbox")).toBeInTheDocument();
      expect(screen.getByText("PersonalInbox")).toBeInTheDocument();
    });

    const refreshBtn = screen.getByText("Refresh");
    expect(refreshBtn).toBeInTheDocument();
    expect(refreshBtn.closest(".top-bar-right")).toBeInTheDocument();

    const loginBtn = screen.getByText("Login");
    expect(loginBtn).toBeInTheDocument();
    expect(loginBtn.closest(".top-bar-right")).toBeInTheDocument();

    const logoutBtn = screen.getByText("Logout");
    expect(logoutBtn).toBeInTheDocument();
    expect(logoutBtn.closest(".top-bar-right")).toBeInTheDocument();
  });

  it("does not render login button when user is logged in", async () => {
    useAuth.mockReturnValue({ user: { uid: "user-123" }, loading: false });
    render(<Console />);

    expect(screen.queryByText("Login")).not.toBeInTheDocument();
    expect(screen.getByText("Logout")).toBeInTheDocument();
    expect(screen.getByText("Refresh")).toBeInTheDocument();
  });

  it("calls signInWithGoogle when login button is clicked", async () => {
    render(<Console />);

    const loginBtn = await screen.findByText("Login");
    fireEvent.click(loginBtn);
    expect(signInWithGoogle).toHaveBeenCalledTimes(1);
  });

  it("calls logout when logout button is clicked", async () => {
    render(<Console />);

    const logoutBtn = await screen.findByText("Logout");
    fireEvent.click(logoutBtn);
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("calls apiService.GetTree when refresh button is clicked", async () => {
    render(<Console />);

    const refreshBtn = await screen.findByText("Refresh");
    const initialCallCount = apiService.GetTree.mock.calls.length;
    fireEvent.click(refreshBtn);

    await waitFor(() => {
      expect(apiService.GetTree).toHaveBeenCalledTimes(initialCallCount + 1);
    });
  });

  it("collapses the rest of the tree and opens only chosen item path in tree view when an inbox button is clicked", async () => {
    const { container } = render(<Console />);

    // Click DeepInbox
    const deepInboxBtn = await screen.findByText("DeepInbox");
    fireEvent.click(deepInboxBtn);

    await waitFor(() => {
      expect(screen.getAllByText("Deep Inbox Task").length).toBeGreaterThanOrEqual(1);
    });

    // Ensure mobile view remains 'show-tree'
    const consoleLayout = container.querySelector(".console-layout");
    expect(consoleLayout).toHaveClass("show-tree");
    expect(consoleLayout).not.toHaveClass("show-details");
  });

  it("opens add tasks popup when + button is clicked and adds multiple tasks on submit", async () => {
    render(<Console />);

    await waitFor(() => {
      expect(screen.getByText("DeepInbox")).toBeInTheDocument();
    });

    const addBtn = screen.getByTitle("Add tasks to DeepInbox");
    fireEvent.click(addBtn);

    expect(screen.getByText("Add tasks to DeepInbox")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add tasks to the DeepInbox" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();

    // Verify tree is expanded and node is selected right away when + is clicked
    expect(screen.getAllByText("Deep Inbox Task").length).toBeGreaterThanOrEqual(1);

    const multilineInput = screen.getByLabelText("Tasks (one per line)");
    fireEvent.change(multilineInput, {
      target: { value: "Task Line 1\nTask Line 2\n\nTask Line 3" },
    });

    const submitBtn = screen.getByRole("button", { name: "Add tasks to the DeepInbox" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(apiService.addElement).toHaveBeenCalledWith(
        101,
        "Task Line 1",
        expect.stringContaining("Task Line 1")
      );
      expect(apiService.addElement).toHaveBeenCalledWith(
        101,
        "Task Line 2",
        expect.stringContaining("Task Line 2")
      );
      expect(apiService.addElement).toHaveBeenCalledWith(
        101,
        "Task Line 3",
        expect.stringContaining("Task Line 3")
      );
      expect(apiService.addElement).toHaveBeenCalledTimes(3);
    });
  });

  it("closes add tasks popup when Cancel button is clicked", async () => {
    render(<Console />);

    await waitFor(() => {
      expect(screen.getByText("DeepInbox")).toBeInTheDocument();
    });

    const addBtn = screen.getByTitle("Add tasks to DeepInbox");
    fireEvent.click(addBtn);

    expect(screen.getByText("Add tasks to DeepInbox")).toBeInTheDocument();

    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    fireEvent.click(cancelBtn);

    await waitFor(() => {
      expect(screen.queryByText("Add tasks to DeepInbox")).not.toBeInTheDocument();
    });
  });

  it("toggles creation dates on and off for all tree elements using the top bar Dates switch", async () => {
    const { container } = render(<Console />);

    const personalInboxBtn = await screen.findByText("PersonalInbox");
    fireEvent.click(personalInboxBtn);

    await waitFor(() => {
      expect(screen.getByText("2024-01-10")).toBeInTheDocument();
      expect(screen.getByText("2024-04-12")).toBeInTheDocument();
      expect(screen.getAllByText("2024-05-18").length).toBeGreaterThanOrEqual(1);
    });

    const datesSwitch = screen.getByRole("checkbox", { name: "Dates" });
    expect(datesSwitch).toBeChecked();

    fireEvent.click(datesSwitch);

    expect(datesSwitch).not.toBeChecked();
    expect(container.querySelectorAll(".task-created-date").length).toBe(0);

    fireEvent.click(datesSwitch);

    expect(datesSwitch).toBeChecked();
    expect(screen.getByText("2024-01-10")).toBeInTheDocument();
    expect(screen.getByText("2024-04-12")).toBeInTheDocument();
    expect(screen.getAllByText("2024-05-18").length).toBeGreaterThanOrEqual(1);
  });

  it("toggles element IDs on the tree via top bar Show ids switch while always showing selected task ID in details header", async () => {
    const { container } = render(<Console />);

    const personalInboxBtn = await screen.findByText("PersonalInbox");
    fireEvent.click(personalInboxBtn);

    const showIdsSwitch = screen.getByRole("checkbox", { name: "Show ids" });
    const datesSwitch = screen.getByRole("checkbox", { name: "Dates" });
    expect(showIdsSwitch.closest(".top-bar-right")).toBeInTheDocument();
    expect(datesSwitch.closest(".show-dates-switch").nextElementSibling).toBe(
      showIdsSwitch.closest(".show-ids-switch")
    );
    expect(showIdsSwitch).not.toBeChecked();
    expect(container.querySelectorAll(".task-id-badge").length).toBe(0);

    // Task ID is always shown in ItemDetails header next to the created date even when Show ids is off
    const cardId = screen.getByTestId("task-card-id");
    expect(cardId).toHaveTextContent("#201");
    expect(cardId.closest(".task-card-header-right")).toBeInTheDocument();

    // Turn Show ids ON
    fireEvent.click(showIdsSwitch);
    expect(showIdsSwitch).toBeChecked();

    expect(container.querySelector('[elementid="1"] .task-id-badge')).toHaveTextContent("#1");
    expect(container.querySelector('[elementid="20"] .task-id-badge')).toHaveTextContent("#20");
    expect(container.querySelector('[elementid="201"] .task-id-badge')).toHaveTextContent("#201");

    // Turn Show ids OFF again -> tree badges disappear, details header ID remains
    fireEvent.click(showIdsSwitch);
    expect(showIdsSwitch).not.toBeChecked();
    expect(container.querySelectorAll(".task-id-badge").length).toBe(0);
    expect(screen.getByTestId("task-card-id")).toHaveTextContent("#201");
  });

  it("blocks completing the main root node in both tree checkbox and item details", async () => {
    const { container } = render(<Console />);

    const rootName = await screen.findByText("Root");
    const rootCheckbox = container.querySelector('[elementid="1"] input[type="checkbox"]');
    expect(rootCheckbox).toBeDisabled();

    fireEvent.click(rootName);

    const finishBtn = await screen.findByRole("button", { name: "Finish" });
    expect(finishBtn).toBeDisabled();

    fireEvent.click(finishBtn);
    expect(apiService.finish).not.toHaveBeenCalled();
  });

  it("displays the two 7-day bar charts below the editor when a bag node is selected", async () => {
    apiService.getLast7DaysTree.mockResolvedValue(mockTree);
    render(<Console />);

    const rootName = await screen.findByText("Root");
    fireEvent.click(rootName);

    expect(await screen.findByTestId("bag-charts")).toBeInTheDocument();
    expect(screen.getByText("Completed tasks (last 7 days)")).toBeInTheDocument();
    expect(screen.getByText("Tasks to do (last 7 days)")).toBeInTheDocument();
    await waitFor(() => {
      expect(apiService.getLast7DaysTree).toHaveBeenCalledWith(1);
    });
  });

  it("renders cached inbox buttons immediately while GetTree is still loading and allows instant non-blocking task creation", async () => {
    localStorage.setItem(
      "gt3_cached_inboxes",
      JSON.stringify([
        { elementId: 101, inboxName: "DeepInbox" },
        { elementId: 201, inboxName: "PersonalInbox" },
      ])
    );

    let resolveInitialTree;
    let resolveAddTask;
    apiService.GetTree
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveInitialTree = resolve;
          })
      )
      .mockResolvedValue(mockTree);

    apiService.addElement.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAddTask = resolve;
        })
    );

    render(<Console />);

    // Inbox buttons are rendered synchronously before GetTree finishes
    expect(screen.getByText("DeepInbox")).toBeInTheDocument();
    expect(screen.getByText("PersonalInbox")).toBeInTheDocument();
    expect(screen.getByTestId("tree-loading")).toBeInTheDocument();

    // Open + dialog while tree is still loading in the background
    const addBtn = screen.getByTitle("Add tasks to DeepInbox");
    fireEvent.click(addBtn);

    const multilineInput = screen.getByLabelText("Tasks (one per line)");
    fireEvent.change(multilineInput, {
      target: { value: "Quick Mobile Task" },
    });

    const submitBtn = screen.getByRole("button", { name: "Add tasks to the DeepInbox" });
    fireEvent.click(submitBtn);

    // Dialog closes immediately even though addElement & GetTree are still pending
    await waitFor(() => {
      expect(screen.queryByText("Add tasks to DeepInbox")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("pending-sync-indicator")).toHaveTextContent("Syncing (1)...");

    // Resolve background addElement and initial GetTree
    resolveAddTask(555);
    resolveInitialTree(mockTree);

    await waitFor(() => {
      expect(apiService.addElement).toHaveBeenCalledWith(
        101,
        "Quick Mobile Task",
        expect.stringContaining("Quick Mobile Task")
      );
      expect(screen.queryByTestId("pending-sync-indicator")).not.toBeInTheDocument();
      expect(screen.getAllByText("Deep Inbox Task").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("persists failed inbox tasks in localStorage and retries automatically when connection comes back online", async () => {
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    apiService.addElement
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce(777);

    render(<Console />);

    const addBtn = await screen.findByTitle("Add tasks to DeepInbox");
    fireEvent.click(addBtn);

    fireEvent.change(screen.getByLabelText("Tasks (one per line)"), {
      target: { value: "Offline Elevator Task" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Add tasks to the DeepInbox" }));

    await waitFor(() => {
      expect(screen.getByTestId("pending-sync-indicator")).toHaveTextContent("Pending (1)");
    });
    expect(JSON.parse(localStorage.getItem("gt3_pending_inbox_tasks"))).toHaveLength(1);

    // Simulate phone regaining network connectivity
    window.dispatchEvent(new Event("online"));

    await waitFor(() => {
      expect(apiService.addElement).toHaveBeenCalledTimes(2);
      expect(screen.queryByTestId("pending-sync-indicator")).not.toBeInTheDocument();
      expect(localStorage.getItem("gt3_pending_inbox_tasks")).toBeNull();
    });

    consoleErrorSpy.mockRestore();
  });

  it("avoids duplicate GetTree call while Firebase auth is still initializing", async () => {
    localStorage.setItem(
      "gt3_cached_inboxes",
      JSON.stringify([{ elementId: 101, inboxName: "DeepInbox" }])
    );

    useAuth.mockReturnValue({ user: null, loading: true });
    const { rerender } = render(<Console />);

    // Cached inbox is already interactive while auth is loading, and GetTree hasn't fired prematurely
    expect(screen.getByText("DeepInbox")).toBeInTheDocument();
    expect(apiService.GetTree).not.toHaveBeenCalled();

    useAuth.mockReturnValue({ user: { uid: "user-123" }, loading: false });
    rerender(<Console />);

    await waitFor(() => {
      expect(apiService.GetTree).toHaveBeenCalledTimes(1);
    });
  });

  it("auto-opens add tasks modal immediately on ?quickAdd=1 (PWA shortcut) targeting last used inbox", async () => {
    localStorage.setItem(
      "gt3_cached_inboxes",
      JSON.stringify([
        { elementId: 101, inboxName: "DeepInbox" },
        { elementId: 201, inboxName: "PersonalInbox" },
      ])
    );
    localStorage.setItem("gt3_last_used_inbox", "201");
    window.history.pushState({}, "", "/?quickAdd=1");

    // Keep GetTree unresolved to verify 0 ms instant modal opening
    apiService.GetTree.mockImplementationOnce(() => new Promise(() => {}));

    render(<Console />);

    expect(await screen.findByText("Add tasks to PersonalInbox")).toBeInTheDocument();
    expect(screen.getByLabelText("Tasks (one per line)")).toHaveFocus();
    expect(window.location.search).toBe("");
  });

  it("auto-opens add tasks modal for a specific inbox when ?add=<InboxName> URL param is used", async () => {
    localStorage.setItem(
      "gt3_cached_inboxes",
      JSON.stringify([
        { elementId: 101, inboxName: "DeepInbox" },
        { elementId: 201, inboxName: "PersonalInbox" },
      ])
    );
    window.history.pushState({}, "", "/?add=personalinbox");

    render(<Console />);

    expect(await screen.findByText("Add tasks to PersonalInbox")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("allows switching inbox via modal chips, remembers last used inbox, and omits redundant Quick Add button", async () => {
    const { container } = render(<Console />);

    const addBtn = await screen.findByTitle("Add tasks to DeepInbox");
    expect(screen.queryByTestId("quick-add-btn")).not.toBeInTheDocument();

    const brandIcon = container.querySelector(".app-brand-icon");
    expect(brandIcon).toBeInTheDocument();
    expect(brandIcon.getAttribute("src")).toContain("/icons/icon-192.png");

    fireEvent.click(addBtn);

    expect(screen.getByText("Add tasks to DeepInbox")).toBeInTheDocument();
    expect(localStorage.getItem("gt3_last_used_inbox")).toBe("101");

    // Switch target inbox directly inside the modal via selector chip
    const selector = screen.getByTestId("dialog-inbox-selector");
    const personalChip = Array.from(selector.querySelectorAll("button")).find(
      (btn) => btn.textContent === "PersonalInbox"
    );
    fireEvent.click(personalChip);

    expect(screen.getByText("Add tasks to PersonalInbox")).toBeInTheDocument();
    expect(localStorage.getItem("gt3_last_used_inbox")).toBe("201");
  });

  it("renders a sticky top bar containing Refresh and Logout buttons and sets --top-bar-offset", async () => {
    const { container } = render(<Console />);

    const topBar = await screen.findByTestId("top-bar");
    expect(topBar).toHaveClass("top-bar", "sticky-top-bar");
    expect(topBar).toContainElement(screen.getByText("Refresh"));
    expect(topBar).toContainElement(screen.getByText("Logout"));

    const consoleRoot = container.querySelector(".console");
    expect(consoleRoot.style.getPropertyValue("--top-bar-offset")).toBe("48px");
  });

  it("toggles PlateEditor debug panel via Show debug checkbox in the top technical bar", async () => {
    render(<Console />);

    const rootName = await screen.findByText("Root");
    fireEvent.click(rootName);

    expect(screen.queryByText("Plate content:")).not.toBeInTheDocument();

    const debugToggle = screen.getByRole("checkbox", { name: "Show debug" });
    expect(debugToggle.closest(".session-debug-bar")).toBeInTheDocument();

    fireEvent.click(debugToggle);
    expect(screen.getByText("Plate content:")).toBeInTheDocument();

    fireEvent.click(debugToggle);
    expect(screen.queryByText("Plate content:")).not.toBeInTheDocument();
  });

  it("initializes a new task from context menu with title 'Task name' and empty body", async () => {
    render(<Console />);

    const rootName = await screen.findByText("Root");
    fireEvent.contextMenu(rootName);

    const newTaskMenuItem = await screen.findByText(/New task under/i);
    fireEvent.click(newTaskMenuItem);

    expect(await screen.findByText("Task name")).toBeInTheDocument();
    expect(screen.queryByText("empty")).not.toBeInTheDocument();
  });

  it("deep-links via ?task=<elementId> once tree loads: expands full path, selects task, switches to details view, and clears only task param", async () => {
    const journalBackLinkUrl =
      "https://journal.productivitytools.top/List?treeId=12&pageId=34";
    const treeWithNestedTask = {
      ...mockTree,
      elements: [
        {
          ...mockTree.elements[0],
          elements: [
            {
              ...mockTree.elements[0].elements[0],
              elements: [
                {
                  elementId: 1011,
                  parentId: 101,
                  name: "Journal Created Task",
                  status: "New",
                  type: "Task",
                  inboxName: null,
                  created: "2024-06-01T08:00:00",
                  details: JSON.stringify([
                    { type: "title", children: [{ text: "Journal Created Task" }] },
                    {
                      type: "p",
                      children: [
                        { text: "Zadanie utworzone w " },
                        {
                          type: "a",
                          url: journalBackLinkUrl,
                          children: [{ text: "notatce" }],
                        },
                        { text: "" },
                      ],
                    },
                  ]),
                  elements: [],
                },
              ],
            },
          ],
        },
        mockTree.elements[1],
      ],
    };

    let resolveTree;
    apiService.GetTree.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveTree = resolve;
        })
    );
    window.history.pushState({}, "", "/?task=1011&keep=yes#section");

    const { container } = render(<Console />);

    // Waits until hasTreeLoaded before clearing ?task from URL
    expect(window.location.search).toBe("?task=1011&keep=yes");

    resolveTree(treeWithNestedTask);

    await waitFor(() => {
      // Full path expanded in tree
      expect(screen.getByText("Work Folder")).toBeInTheDocument();
      expect(screen.getByText("Deep Inbox Task")).toBeInTheDocument();
      expect(screen.getAllByText("Journal Created Task").length).toBeGreaterThanOrEqual(2);
    });

    // Selected task details rendered with Journal back-link
    const noteLink = screen.getByRole("link", { name: "notatce" });
    expect(noteLink).toHaveAttribute("href", journalBackLinkUrl);

    // Selected in tree and mobile view switched to details
    const selectedTreeNode = container.querySelector('[elementid="1011"]');
    expect(selectedTreeNode).toHaveClass("Mui-selected");
    const consoleLayout = container.querySelector(".console-layout");
    expect(consoleLayout).toHaveClass("show-details");
    expect(consoleLayout).not.toHaveClass("show-tree");

    // Only `task` query param removed; other params and hash preserved
    expect(window.location.search).toBe("?keep=yes");
    expect(window.location.hash).toBe("#section");
  });

  it("handles non-matching or invalid ?task=<elementId> gracefully after tree loads and clears the param", async () => {
    let resolveTree;
    apiService.GetTree.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveTree = resolve;
        })
    );
    window.history.pushState({}, "", "/?task=999999");

    const { container } = render(<Console />);

    // Do not give up before tree loads
    expect(window.location.search).toBe("?task=999999");

    resolveTree(mockTree);

    await waitFor(() => {
      expect(screen.getByText("Root")).toBeInTheDocument();
      expect(window.location.search).toBe("");
    });

    expect(
      screen.getByText("Select a task from the tree to view details")
    ).toBeInTheDocument();
    const consoleLayout = container.querySelector(".console-layout");
    expect(consoleLayout).toHaveClass("show-tree");
    expect(consoleLayout).not.toHaveClass("show-details");
  });

  it("moves a task between folders via drag-and-drop with both StructureTree and PlateEditor mounted without backend conflicts", async () => {
    const freshTree = JSON.parse(JSON.stringify(mockTree));
    apiService.GetTree.mockResolvedValueOnce(freshTree);

    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    try {
      const { container } = render(<Console />);

      // Expand via DeepInbox button so Root (1) -> Work Folder (10) -> Deep Inbox Task (101)
      // AND Personal Folder (20) are visible, and PlateEditor is mounted for Deep Inbox Task!
      const deepInboxBtn = await screen.findByText("DeepInbox");
      fireEvent.click(deepInboxBtn);

      await waitFor(() => {
        expect(container.querySelector('[elementid="101"] .tree-node-box')).toBeInTheDocument();
        expect(container.querySelector('[elementid="20"] .tree-node-box')).toBeInTheDocument();
        expect(container.querySelector(".plate-editor-wrapper")).toBeInTheDocument();
      });

      const taskRow = container.querySelector('[elementid="101"] .tree-node-box');
      const personalFolderRow = container.querySelector('[elementid="20"] .tree-node-box');
      expect(taskRow).toHaveAttribute("draggable", "true");

      fireEvent.dragStart(taskRow);
      fireEvent.dragEnter(personalFolderRow);
      fireEvent.dragOver(personalFolderRow);
      fireEvent.drop(personalFolderRow);
      fireEvent.dragEnd(taskRow);

      await waitFor(() => {
        expect(apiService.moveElement).toHaveBeenCalledWith(101, 20);
      });

      const backendConflictCalls = consoleErrorSpy.mock.calls.filter((args) =>
        args.join(" ").includes("Cannot have two HTML5 backends")
      );
      expect(backendConflictCalls).toHaveLength(0);
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("handles dropping onto a folder with null elements without crashing and preserves unrelated selectedElement parentId", async () => {
    const treeWithNullElements = {
      elementId: 1,
      parentId: null,
      name: "Root",
      status: "New",
      type: "User",
      inboxName: null,
      elements: [
        {
          elementId: 10,
          parentId: 1,
          name: "Work Folder",
          status: "New",
          type: "TaskBag",
          inboxName: "WorkInbox",
          elements: [
            {
              elementId: 101,
              parentId: 10,
              name: "Selected Task A",
              status: "New",
              type: "Task",
              details: '[{"type":"title","children":[{"text":"Selected Task A"}]},{"type":"p","children":[{"text":""}]}]',
              elements: [],
            },
            {
              elementId: 102,
              parentId: 10,
              name: "Dragged Task B",
              status: "New",
              type: "Task",
              elements: [],
            },
          ],
        },
        {
          elementId: 30,
          parentId: 1,
          name: "Empty Null Folder",
          status: "New",
          type: "TaskBag",
          inboxName: null,
          elements: null,
        },
      ],
    };

    apiService.GetTree.mockResolvedValueOnce(treeWithNullElements);
    const { container } = render(<Console />);

    // Open Work Folder via its inbox button
    const workInboxBtn = await screen.findByText("WorkInbox");
    fireEvent.click(workInboxBtn);

    await waitFor(() => {
      expect(container.querySelector('[elementid="101"] .tree-node-box')).toBeInTheDocument();
      expect(container.querySelector('[elementid="102"] .tree-node-box')).toBeInTheDocument();
      expect(container.querySelector('[elementid="30"] .tree-node-box')).toBeInTheDocument();
    });

    // Select Task A (101)
    fireEvent.click(screen.getByText("Selected Task A"));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    });

    // Drag Task B (102) into Empty Null Folder (30)
    const taskBRow = container.querySelector('[elementid="102"] .tree-node-box');
    const nullFolderRow = container.querySelector('[elementid="30"] .tree-node-box');

    fireEvent.dragStart(taskBRow);
    fireEvent.dragEnter(nullFolderRow);
    fireEvent.dragOver(nullFolderRow);
    fireEvent.drop(nullFolderRow);
    fireEvent.dragEnd(taskBRow);

    await waitFor(() => {
      expect(apiService.moveElement).toHaveBeenCalledWith(102, 30);
    });

    // Click Save on Task A — its ParentId MUST still be 10 (Work Folder), NOT 30!
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(apiService.updateElement).toHaveBeenCalledWith(
        10,
        101,
        "Selected Task A",
        expect.any(String)
      );
    });

    // Attempt to drop Work Folder (10) onto its own child Selected Task A (101) — must be ignored safely
    apiService.moveElement.mockClear();
    const workFolderRow = container.querySelector('[elementid="10"] > .MuiTreeItem-content .tree-node-box');
    const taskARow = container.querySelector('[elementid="101"] .tree-node-box');

    fireEvent.dragStart(workFolderRow);
    fireEvent.dragEnter(taskARow);
    fireEvent.dragOver(taskARow);
    fireEvent.drop(taskARow);
    fireEvent.dragEnd(workFolderRow);

    expect(apiService.moveElement).not.toHaveBeenCalled();
    expect(container.querySelector('[elementid="10"]')).toBeInTheDocument();
    expect(container.querySelector('[elementid="101"]')).toBeInTheDocument();
  });

  it("refreshes a selected task via per-task Refresh button, reloading PlateEditor content and syncing tree item name/status", async () => {
    const freshTree = JSON.parse(JSON.stringify(mockTree));
    apiService.GetTree.mockResolvedValueOnce(freshTree);
    apiService.getElement.mockResolvedValueOnce({
      elementId: 101,
      parentId: 10,
      name: "MCP Updated Task",
      details: JSON.stringify([
        { type: "title", children: [{ text: "MCP Updated Task" }] },
        { type: "p", children: [{ text: "Fresh body from MCP server" }] },
      ]),
      detailsType: "Slate",
      inboxName: "DeepInbox",
      type: "Task",
      status: "InProgress",
      created: "2024-03-05T09:15:00",
      initialization: "2024-03-05T09:15:00",
      started: "2024-03-05T10:00:00",
      finished: null,
    });

    const { container } = render(<Console />);

    const deepInboxBtn = await screen.findByText("DeepInbox");
    fireEvent.click(deepInboxBtn);

    const taskRefreshBtn = await screen.findByTestId("refresh-task-button");
    expect(taskRefreshBtn).not.toBeDisabled();

    fireEvent.click(taskRefreshBtn);

    await waitFor(() => {
      expect(apiService.getElement).toHaveBeenCalledWith(101);
      expect(screen.getByText("Fresh body from MCP server")).toBeInTheDocument();
      const treeNode = container.querySelector('[elementid="101"] .task-name-text');
      expect(treeNode).toHaveTextContent("MCP Updated Task");
    });
  });

  it("still inserts a newly auto-created task into the tree without stealing selection when user switches tasks mid-add", async () => {
    const freshTree = JSON.parse(JSON.stringify(mockTree));
    apiService.GetTree.mockResolvedValueOnce(freshTree);

    let resolveAdd;
    apiService.addElement.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAdd = resolve;
        })
    );

    const { container } = render(<Console />);

    // Open context menu on Root and create a new task (autoCreate addElement starts in flight)
    const rootName = await screen.findByText("Root");
    fireEvent.contextMenu(rootName);
    fireEvent.click(await screen.findByText(/New task under/i));

    await waitFor(() => {
      expect(apiService.addElement).toHaveBeenCalledTimes(1);
    });

    // Switch to PersonalInbox BEFORE addElement resolves
    fireEvent.click(screen.getByText("PersonalInbox"));
    await waitFor(() => {
      expect(container.querySelector('[elementid="201"]')).toHaveClass("Mui-selected");
    });

    // Now addElement resolves -> task 999 must be inserted under Root WITHOUT hijacking selection from 201
    resolveAdd(999);

    await waitFor(() => {
      expect(container.querySelector('[elementid="999"]')).toBeInTheDocument();
      expect(container.querySelector('[elementid="201"]')).toHaveClass("Mui-selected");
    });
  });
});
