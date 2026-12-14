import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import OAuthConsent, {
  buildDeniedRedirectUrl,
  isAllowedRedirectUri,
  isOAuthConsentPath,
} from "../index";
import { useAuth } from "../../../Session/AuthContext";
import { signInWithGoogle, logout } from "../../../Session/firebase";
import apiService from "../../../services/apiService";

jest.mock("../../../Session/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("../../../Session/firebase", () => ({
  signInWithGoogle: jest.fn(),
  logout: jest.fn(),
}));

jest.mock("../../../services/apiService", () => ({
  approveMcpOAuth: jest.fn(),
}));

describe("OAuthConsent page (/oauth/consent)", () => {
  const validQuery =
    "?client_id=gt3_client_123" +
    "&client_name=Jetski" +
    "&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback" +
    "&scope=mcp%3Aread+mcp%3Awrite" +
    "&state=state-xyz" +
    "&code_challenge=challenge-abc" +
    "&code_challenge_method=S256" +
    "&resource=https%3A%2F%2Ftasks-api.productivitytools.top%2Fmcp";

  beforeEach(() => {
    jest.clearAllMocks();
    window.history.pushState({}, "", `/oauth/consent${validQuery}`);
    useAuth.mockReturnValue({ user: null, loading: false });
  });

  afterEach(() => {
    window.history.pushState({}, "", "/");
  });

  it("matches /oauth/consent route paths cleanly via isOAuthConsentPath", () => {
    expect(isOAuthConsentPath("/oauth/consent")).toBe(true);
    expect(isOAuthConsentPath("/oauth/consent/")).toBe(true);
    expect(isOAuthConsentPath("/OAuth/Consent")).toBe(true);
    expect(isOAuthConsentPath("/")).toBe(false);
    expect(isOAuthConsentPath("/oauth/other")).toBe(false);
    expect(isOAuthConsentPath(null)).toBe(false);
  });

  it("validates redirect_uri strictly in buildDeniedRedirectUrl and isAllowedRedirectUri", () => {
    const httpsDenied = buildDeniedRedirectUrl(
      "https://antigravity.google/oauth-callback",
      "state-123"
    );
    expect(httpsDenied).toBeTruthy();
    const parsedHttps = new URL(httpsDenied);
    expect(parsedHttps.origin).toBe("https://antigravity.google");
    expect(parsedHttps.searchParams.get("error")).toBe("access_denied");
    expect(parsedHttps.searchParams.get("error_description")).toBe(
      "The user denied the authorization request."
    );
    expect(parsedHttps.searchParams.get("state")).toBe("state-123");

    expect(buildDeniedRedirectUrl("http://localhost:8765/cb", "s")).toContain("error=access_denied");
    expect(buildDeniedRedirectUrl("http://127.0.0.1:8765/cb", "s")).toContain("error=access_denied");
    expect(buildDeniedRedirectUrl("http://[::1]:8765/cb", "s")).toContain("error=access_denied");

    // Reject unsafe or non-loopback HTTP URIs
    expect(buildDeniedRedirectUrl("http://evil.example.com/cb", "s")).toBeNull();
    expect(buildDeniedRedirectUrl("javascript:alert(1)", "s")).toBeNull();
    expect(buildDeniedRedirectUrl("data:text/html,hi", "s")).toBeNull();
    expect(buildDeniedRedirectUrl("not-a-url", "s")).toBeNull();
    expect(isAllowedRedirectUri("")).toBe(false);
  });

  it("shows invalid request error when required OAuth parameters are missing", () => {
    window.history.pushState({}, "", "/oauth/consent?client_id=only-client");
    render(<OAuthConsent />);

    expect(screen.getByText(/Brakuje wymaganych parametrów OAuth/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Zaloguj się przez Google/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Zezwól" })).not.toBeInTheDocument();
  });

  it("shows loading state while Firebase session is being checked", () => {
    useAuth.mockReturnValue({ user: null, loading: true });
    render(<OAuthConsent />);

    expect(screen.getByText(/Sprawdzanie sesji Google \/ Firebase/i)).toBeInTheDocument();
  });

  it("shows Google login button when user is logged out (or cached offline placeholder) and triggers signInWithGoogle", () => {
    useAuth.mockReturnValue({
      user: { email: "cached@example.com", isCachedOfflineUser: true },
      loading: false,
    });
    render(<OAuthConsent />);

    expect(screen.getByText("Jetski")).toBeInTheDocument();
    const loginBtn = screen.getByRole("button", { name: "Zaloguj się przez Google" });
    fireEvent.click(loginBtn);

    expect(signInWithGoogle).toHaveBeenCalledTimes(1);
  });

  it("approves OAuth with read-only scope when mcp:write is unchecked and redirects to backend redirectUrl", async () => {
    useAuth.mockReturnValue({
      user: { email: "pwujczyk@gmail.com" },
      loading: false,
    });
    apiService.approveMcpOAuth.mockResolvedValue({
      redirectUrl: "https://antigravity.google/oauth-callback?code=gt3_code_1&state=state-xyz",
    });
    const onRedirect = jest.fn();

    render(<OAuthConsent onRedirect={onRedirect} />);

    expect(screen.getByText("pwujczyk@gmail.com")).toBeInTheDocument();
    expect(screen.getByText("antigravity.google")).toBeInTheDocument();

    const writeCheckbox = screen.getByTestId("scope-write-checkbox");
    expect(writeCheckbox).toBeChecked();
    fireEvent.click(writeCheckbox);
    expect(writeCheckbox).not.toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Zezwól" }));

    await waitFor(() => {
      expect(apiService.approveMcpOAuth).toHaveBeenCalledWith({
        client_id: "gt3_client_123",
        redirect_uri: "https://antigravity.google/oauth-callback",
        scope: "mcp:read",
        state: "state-xyz",
        code_challenge: "challenge-abc",
        code_challenge_method: "S256",
        resource: "https://tasks-api.productivitytools.top/mcp",
      });
      expect(onRedirect).toHaveBeenCalledWith(
        "https://antigravity.google/oauth-callback?code=gt3_code_1&state=state-xyz"
      );
    });
  });

  it("approves OAuth with default mcp:read mcp:write scope and allows switching account", async () => {
    useAuth.mockReturnValue({
      user: { email: "pwujczyk@gmail.com" },
      loading: false,
    });
    apiService.approveMcpOAuth.mockResolvedValue({
      redirectUrl: "https://antigravity.google/oauth-callback?code=gt3_code_2&state=state-xyz",
    });
    const onRedirect = jest.fn();

    render(<OAuthConsent onRedirect={onRedirect} />);

    fireEvent.click(screen.getByRole("button", { name: "Zmień konto" }));
    expect(logout).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Zezwól" }));

    await waitFor(() => {
      expect(apiService.approveMcpOAuth).toHaveBeenCalledWith(
        expect.objectContaining({ scope: "mcp:read mcp:write" })
      );
      expect(onRedirect).toHaveBeenCalledWith(
        "https://antigravity.google/oauth-callback?code=gt3_code_2&state=state-xyz"
      );
    });
  });

  it("redirects with error=access_denied and preserved state when user clicks Odrzuć", () => {
    useAuth.mockReturnValue({
      user: { email: "pwujczyk@gmail.com" },
      loading: false,
    });
    const onRedirect = jest.fn();

    render(<OAuthConsent onRedirect={onRedirect} />);

    fireEvent.click(screen.getByRole("button", { name: "Odrzuć" }));

    expect(onRedirect).toHaveBeenCalledTimes(1);
    const target = new URL(onRedirect.mock.calls[0][0]);
    expect(target.origin).toBe("https://antigravity.google");
    expect(target.pathname).toBe("/oauth-callback");
    expect(target.searchParams.get("error")).toBe("access_denied");
    expect(target.searchParams.get("state")).toBe("state-xyz");
  });

  it("shows an inline error when deny is attempted with an unsafe redirect_uri", () => {
    useAuth.mockReturnValue({
      user: { email: "pwujczyk@gmail.com" },
      loading: false,
    });
    const onRedirect = jest.fn();

    render(
      <OAuthConsent
        onRedirect={onRedirect}
        search="?client_id=c1&redirect_uri=http%3A%2F%2Fevil.example%2Fcb&code_challenge=abc"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Odrzuć" }));

    expect(onRedirect).not.toHaveBeenCalled();
    expect(screen.getByText("Nieprawidłowy adres redirect_uri.")).toBeInTheDocument();
  });

  it("displays account permission error on 403 and server error_description on 400", async () => {
    useAuth.mockReturnValue({
      user: { email: "noaccess@example.com" },
      loading: false,
    });
    apiService.approveMcpOAuth.mockRejectedValueOnce({
      response: { status: 403, data: { error: "access_denied" } },
    });

    render(<OAuthConsent onRedirect={jest.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Zezwól" }));

    expect(
      await screen.findByText(
        "Konto noaccess@example.com nie ma uprawnień do korzystania z GetTask3 API."
      )
    ).toBeInTheDocument();

    // Retry fails with 400 error_description
    apiService.approveMcpOAuth.mockRejectedValueOnce({
      response: {
        status: 400,
        data: { error_description: "Invalid PKCE code_challenge." },
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Zezwól" }));

    expect(await screen.findByText("Invalid PKCE code_challenge.")).toBeInTheDocument();
  });
});
