import React from "react";
import { render, screen } from "@testing-library/react";
import App from "../App";

jest.mock("../Session/AuthContext", () => ({
  AuthProvider: ({ children }) => <>{children}</>,
  useAuth: () => ({ user: null, loading: false }),
}));

jest.mock("../Components/Console", () => () => <div data-testid="mock-console">Console</div>);

jest.mock("../Session/firebase", () => ({
  signInWithGoogle: jest.fn(),
  logout: jest.fn(),
}));

jest.mock("../services/apiService", () => ({
  approveMcpOAuth: jest.fn(),
}));

describe("App routing", () => {
  afterEach(() => {
    window.history.pushState({}, "", "/");
  });

  it("renders OAuthConsent standalone without Console chrome on /oauth/consent", () => {
    window.history.pushState(
      {},
      "",
      "/oauth/consent?client_id=c1&client_name=Jetski&redirect_uri=https%3A%2F%2Fantigravity.google%2Fcb&code_challenge=ch1"
    );

    render(<App />);

    expect(screen.getByTestId("oauth-consent-page")).toBeInTheDocument();
    expect(screen.getByText("Autoryzacja GetTask3 MCP")).toBeInTheDocument();
    expect(screen.queryByTestId("mock-console")).not.toBeInTheDocument();
  });

  it("renders Console on normal routes (including query params like ?task=...)", () => {
    window.history.pushState({}, "", "/?task=101");

    render(<App />);

    expect(screen.getByTestId("mock-console")).toBeInTheDocument();
    expect(screen.queryByTestId("oauth-consent-page")).not.toBeInTheDocument();
  });
});
