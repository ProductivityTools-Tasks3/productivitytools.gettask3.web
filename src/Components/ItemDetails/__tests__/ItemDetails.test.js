import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ItemDetails from "../index";
import apiService from "../../../services/apiService";

jest.mock("../../../services/apiService", () => ({
  updateElement: jest.fn().mockResolvedValue({}),
  addElement: jest.fn().mockResolvedValue(123),
  getElement: jest.fn().mockResolvedValue(null),
  start: jest.fn().mockResolvedValue({}),
  changeType: jest.fn().mockResolvedValue(true),
  setInboxName: jest.fn().mockResolvedValue({}),
  clearInboxName: jest.fn().mockResolvedValue({}),
  getLast7DaysTree: jest.fn().mockResolvedValue(null),
}));

describe("ItemDetails", () => {
  const initialTask = {
    elementId: 10,
    parentId: 1,
    name: "Task 10",
    type: "Task",
    status: "InProgress",
    inboxName: null,
    details: JSON.stringify([
      { type: "title", children: [{ text: "Task 10 Title" }] },
      { type: "p", children: [{ text: "Task 10 Body" }] },
    ]),
  };

  it("renders task title, body, status badge, and 'Set inbox name' button", () => {
    render(<ItemDetails selectedElement={initialTask} onChange={jest.fn()} />);

    expect(screen.getByText("Task 10 Title")).toBeInTheDocument();
    expect(screen.getByText("Task 10 Body")).toBeInTheDocument();
    expect(screen.getByText("InProgress")).toBeInTheDocument();
    expect(screen.getByText("Set inbox name")).toBeInTheDocument();
  });

  it("renders inbox name on button when inboxName is filled", () => {
    const taskWithInbox = { ...initialTask, inboxName: "PersonalInbox" };
    render(<ItemDetails selectedElement={taskWithInbox} onChange={jest.fn()} />);

    expect(screen.getByText("PersonalInbox")).toBeInTheDocument();
  });

  it("opens popup dialog when inbox name button is clicked and allows saving new inbox name", async () => {
    const handleChange = jest.fn();
    render(<ItemDetails selectedElement={initialTask} onChange={handleChange} />);

    const inboxBtn = screen.getByText("Set inbox name");
    fireEvent.click(inboxBtn);

    expect(screen.getByText("Set Inbox Name")).toBeInTheDocument();
    const input = screen.getByLabelText("Inbox Name");
    fireEvent.change(input, { target: { value: "WorkInbox" } });

    const saveBtn = screen.getByRole("button", { name: "Save" });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(apiService.setInboxName).toHaveBeenCalledWith(10, "WorkInbox");
      expect(handleChange).toHaveBeenCalledWith("inboxName", "WorkInbox");
    });
  });

  it("allows clearing inbox name via dialog Clear button", async () => {
    const handleChange = jest.fn();
    const taskWithInbox = { ...initialTask, inboxName: "WorkInbox" };
    render(<ItemDetails selectedElement={taskWithInbox} onChange={handleChange} />);

    const inboxBtn = screen.getByText("WorkInbox");
    fireEvent.click(inboxBtn);

    const clearBtn = screen.getByRole("button", { name: "Clear" });
    fireEvent.click(clearBtn);

    await waitFor(() => {
      expect(apiService.clearInboxName).toHaveBeenCalledWith(10);
      expect(handleChange).toHaveBeenCalledWith("inboxName", null);
    });
  });

  it("calls apiService.updateElement and onChange with updated details on Save", async () => {
    const handleChange = jest.fn();
    render(<ItemDetails selectedElement={initialTask} onChange={handleChange} />);

    const saveBtn = screen.getByRole("button", { name: "Save" });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(apiService.updateElement).toHaveBeenCalledWith(
        initialTask.parentId,
        initialTask.elementId,
        initialTask.name,
        expect.stringContaining("Task 10 Title")
      );
      expect(handleChange).toHaveBeenCalledWith(
        "details",
        expect.stringContaining("Task 10 Title")
      );
    });
  });

  it("renders Back button when onBack is provided and calls it when clicked", () => {
    const handleBack = jest.fn();
    render(<ItemDetails selectedElement={initialTask} onChange={jest.fn()} onBack={handleBack} />);

    const backBtn = screen.getByText("← Tasks");
    expect(backBtn).toBeInTheDocument();

    fireEvent.click(backBtn);
    expect(handleBack).toHaveBeenCalledTimes(1);
  });

  it("switches to new task when selectedElement changes", () => {
    const { rerender } = render(
      <ItemDetails selectedElement={initialTask} onChange={jest.fn()} />
    );
    expect(screen.getByText("Task 10 Title")).toBeInTheDocument();

    const secondTask = {
      elementId: 20,
      parentId: 1,
      name: "Task 20",
      type: "Task",
      status: "Finished",
      inboxName: "SecondInbox",
      details: JSON.stringify([
        { type: "title", children: [{ text: "Task 20 Title" }] },
        { type: "p", children: [{ text: "Task 20 Body" }] },
      ]),
    };

    rerender(<ItemDetails selectedElement={secondTask} onChange={jest.fn()} />);
    expect(screen.getByText("Task 20 Title")).toBeInTheDocument();
    expect(screen.getByText("Task 20 Body")).toBeInTheDocument();
    expect(screen.getByText("Finished")).toBeInTheDocument();
    expect(screen.getByText("SecondInbox")).toBeInTheDocument();
  });

  it("disables FINISH button for root (User/email) element and enables it for regular tasks", () => {
    const handleFinish = jest.fn();
    const rootElement = {
      elementId: 1,
      parentId: null,
      name: "user@example.com",
      type: "User",
      status: "New",
    };

    const { rerender } = render(
      <ItemDetails
        selectedElement={rootElement}
        isRoot={true}
        finishAction={handleFinish}
        onChange={jest.fn()}
      />
    );

    const finishBtn = screen.getByRole("button", { name: "Finish" });
    expect(finishBtn).toBeDisabled();
    fireEvent.click(finishBtn);
    expect(handleFinish).not.toHaveBeenCalled();

    rerender(
      <ItemDetails
        selectedElement={initialTask}
        isRoot={false}
        finishAction={handleFinish}
        onChange={jest.fn()}
      />
    );

    const enabledFinishBtn = screen.getByRole("button", { name: "Finish" });
    expect(enabledFinishBtn).not.toBeDisabled();
    fireEvent.click(enabledFinishBtn);
    expect(handleFinish).toHaveBeenCalledTimes(1);
  });

  it("renders two 7-day bar charts below the editor for TaskBag and User nodes, but not for Task nodes", async () => {
    const bagElement = {
      elementId: 30,
      parentId: 1,
      name: "Work Bag",
      type: "TaskBag",
      status: "New",
      elements: [],
    };
    const userRootElement = {
      elementId: 1,
      parentId: null,
      name: "user@example.com",
      type: "User",
      status: "New",
      elements: [],
    };

    const { rerender } = render(
      <ItemDetails selectedElement={initialTask} onChange={jest.fn()} />
    );
    expect(screen.queryByTestId("bag-charts")).not.toBeInTheDocument();

    rerender(<ItemDetails selectedElement={bagElement} onChange={jest.fn()} />);
    expect(await screen.findByTestId("bag-charts")).toBeInTheDocument();
    expect(screen.getByText("Completed tasks (last 7 days)")).toBeInTheDocument();
    expect(screen.getByText("Tasks to do (last 7 days)")).toBeInTheDocument();

    rerender(<ItemDetails selectedElement={userRootElement} isRoot={true} onChange={jest.fn()} />);
    expect(await screen.findByTestId("bag-charts")).toBeInTheDocument();
  });

  it("displays #elementId next to created date in task card header for saved tasks and omits it when elementId is null", () => {
    const taskWithDate = {
      ...initialTask,
      created: "2025-07-04T15:20:00",
    };

    const { rerender, container } = render(
      <ItemDetails selectedElement={taskWithDate} onChange={jest.fn()} />
    );

    const cardId = screen.getByTestId("task-card-id");
    expect(cardId).toHaveTextContent("#10");
    expect(cardId).toHaveAttribute("title", "ID: 10");
    expect(cardId).toHaveClass("task-card-id");

    const headerRight = container.querySelector(".task-card-header-right");
    expect(headerRight).toContainElement(cardId);
    expect(headerRight.querySelector(".task-card-date")).toHaveTextContent("2025-07-04");

    const unsavedTask = {
      ...taskWithDate,
      elementId: null,
      _clientInstanceId: "unsaved-1",
    };
    rerender(<ItemDetails selectedElement={unsavedTask} onChange={jest.fn()} />);
    expect(screen.queryByTestId("task-card-id")).not.toBeInTheDocument();

    const savedWithNewId = {
      ...unsavedTask,
      elementId: 456,
    };
    rerender(<ItemDetails selectedElement={savedWithNewId} onChange={jest.fn()} />);
    expect(screen.getByTestId("task-card-id")).toHaveTextContent("#456");
  });
});
