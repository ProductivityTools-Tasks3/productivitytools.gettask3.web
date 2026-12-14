import axios from "axios";
import apiService from "../apiService";
import statusService from "../statusService";
import { getAuthToken } from "../../Session/firebase";

jest.mock("axios");

jest.mock("../../Session/firebase", () => ({
  auth: {
    currentUser: {
      getIdToken: jest.fn(),
      refreshToken: "mock-refresh-token",
    },
  },
  getAuthToken: jest.fn(),
  waitForAuth: jest.fn(),
}));

describe("apiService long-running session, token handling, and statusService reporting", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    statusService.reset();
  });

  it("calls authorized endpoints with the token from getAuthToken and reports success to statusService", async () => {
    getAuthToken.mockResolvedValue("valid-fresh-token");
    axios.post.mockResolvedValue({ data: { success: true } });

    const result = await apiService.finish(123);

    expect(getAuthToken).toHaveBeenCalled();
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining("Task/Finish"),
      { ElementId: 123 },
      { headers: { Authorization: "Bearer valid-fresh-token" } }
    );
    expect(result).toEqual({ success: true });

    const status = statusService.getState();
    expect(status.current.type).toBe("success");
    expect(status.current.message).toBe("Task set to finished on the server");
    expect(status.current.durationMs).toEqual(expect.any(Number));
  });

  it("reports error to statusService when an API request fails", async () => {
    getAuthToken.mockResolvedValue("valid-fresh-token");
    axios.post.mockRejectedValue(new Error("Server unavailable"));

    await expect(apiService.updateElement(1, 10, "Task", "[]")).rejects.toThrow("Server unavailable");

    const status = statusService.getState();
    expect(status.current.type).toBe("error");
    expect(status.current.message).toBe("Server unavailable");
  });

  it("automatically force-refreshes token and retries when encountering a 401 response", async () => {
    getAuthToken.mockResolvedValueOnce("stale-expired-token");
    getAuthToken.mockResolvedValueOnce("new-refreshed-token");

    const error401 = { response: { status: 401 } };

    axios.post
      .mockRejectedValueOnce(error401)
      .mockResolvedValueOnce({ data: { tree: "loaded" } });

    const result = await apiService.GetTree();

    expect(getAuthToken).toHaveBeenCalledTimes(2);
    expect(getAuthToken).toHaveBeenNthCalledWith(1);
    expect(getAuthToken).toHaveBeenNthCalledWith(2, true);

    expect(axios.post).toHaveBeenCalledTimes(2);
    expect(axios.post).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("Task/TodayList"),
      { ElementId: null, Path: "" },
      { headers: { Authorization: "Bearer new-refreshed-token" } }
    );
    expect(result).toEqual({ tree: "loaded" });

    const status = statusService.getState();
    expect(status.current.type).toBe("success");
    expect(status.current.message).toBe("Task tree received!");
  });

  it("posts OAuth consent approval to /oauth/approve on the API origin with Firebase Bearer JWT", async () => {
    getAuthToken.mockResolvedValue("firebase-id-token");
    axios.post.mockResolvedValue({
      data: { redirectUrl: "https://antigravity.google/cb?code=gt3_code_1&state=s1" },
    });

    const payload = {
      client_id: "gt3_client_1",
      redirect_uri: "https://antigravity.google/cb",
      scope: "mcp:read mcp:write",
      state: "s1",
      code_challenge: "ch1",
      code_challenge_method: "S256",
      resource: "https://tasks-api.productivitytools.top/mcp",
    };

    const result = await apiService.approveMcpOAuth(payload);

    expect(axios.post).toHaveBeenCalledWith(
      "https://tasks-api.productivitytools.top/oauth/approve",
      payload,
      {
        headers: {
          Authorization: "Bearer firebase-id-token",
          "Content-Type": "application/json",
        },
      }
    );
    expect(result).toEqual({
      redirectUrl: "https://antigravity.google/cb?code=gt3_code_1&state=s1",
    });
  });

  it("fetches a single task via GET Task/{elementId} with Bearer auth and reports status", async () => {
    getAuthToken.mockResolvedValue("valid-token");
    const taskPayload = {
      elementId: 49189,
      parentId: 123,
      name: "Refreshed task",
      details: '[{"type":"title","children":[{"text":"Refreshed task"}]}]',
      detailsType: "Slate",
      type: "Task",
      status: "InProgress",
    };
    axios.get.mockResolvedValue({ data: taskPayload });

    const result = await apiService.getElement(49189);

    expect(axios.get).toHaveBeenCalledWith(
      expect.stringContaining("Task/49189"),
      { headers: { Authorization: "Bearer valid-token" } }
    );
    expect(result).toEqual(taskPayload);
    expect(statusService.getState().current.message).toBe("Task refreshed from server");
  });

  it("supports silent autosave updates without spamming statusService while still surfacing errors", async () => {
    getAuthToken.mockResolvedValue("valid-token");
    axios.post.mockResolvedValueOnce({ data: {} });

    await apiService.updateElement(1, 10, "Task", "[]", { silent: true });

    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining("Task/Update"),
      { ParentId: 1, ElementId: 10, Name: "Task", Details: "[]", DetailsType: "Slate" },
      { headers: { Authorization: "Bearer valid-token" } }
    );
    expect(statusService.getState().current).toBeNull();

    axios.post.mockRejectedValueOnce(new Error("Autosave network error"));
    await expect(
      apiService.updateElement(1, 10, "Task", "[]", { silent: true })
    ).rejects.toThrow("Autosave network error");
    expect(statusService.getState().current.type).toBe("error");
    expect(statusService.getState().current.message).toBe("Autosave network error");
  });
});
