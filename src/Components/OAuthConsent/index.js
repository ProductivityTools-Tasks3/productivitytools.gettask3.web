import React, { useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import FormControlLabel from "@mui/material/FormControlLabel";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { MdCheckCircleOutline, MdLockOutline } from "react-icons/md";
import { useAuth } from "../../Session/AuthContext";
import { signInWithGoogle, logout } from "../../Session/firebase";
import apiService from "../../services/apiService";

export function isOAuthConsentPath(pathname) {
  if (typeof pathname !== "string") return false;
  return pathname.toLowerCase().replace(/\/+$/, "") === "/oauth/consent";
}

export function isAllowedRedirectUri(uri) {
  if (!uri) return false;
  try {
    const parsed = new URL(uri);
    const isHttps = parsed.protocol === "https:";
    const isLoopbackHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "[::1]");
    return isHttps || isLoopbackHttp;
  } catch {
    return false;
  }
}

export function buildDeniedRedirectUrl(redirectUri, state) {
  if (!isAllowedRedirectUri(redirectUri)) return null;
  try {
    const parsed = new URL(redirectUri);
    parsed.searchParams.set("error", "access_denied");
    parsed.searchParams.set("error_description", "The user denied the authorization request.");
    if (state) {
      parsed.searchParams.set("state", state);
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export default function OAuthConsent({ onRedirect, search } = {}) {
  const { user, loading: authLoading } = useAuth();
  const activeUser = user && !user.isCachedOfflineUser ? user : null;

  const queryString =
    search !== undefined
      ? search
      : typeof window !== "undefined" && window.location
      ? window.location.search
      : "";

  const searchParams = useMemo(() => new URLSearchParams(queryString), [queryString]);

  const clientId = searchParams.get("client_id") || "";
  const clientName = searchParams.get("client_name") || clientId || "Aplikacja MCP";
  const redirectUri = searchParams.get("redirect_uri") || "";
  const requestedScope = searchParams.get("scope") || "mcp:read mcp:write";
  const state = searchParams.get("state") || "";
  const codeChallenge = searchParams.get("code_challenge") || "";
  const codeChallengeMethod = searchParams.get("code_challenge_method") || "S256";
  const resource = searchParams.get("resource") || "";

  const initialScopes = useMemo(
    () => new Set(requestedScope.split(/\s+/).filter(Boolean)),
    [requestedScope]
  );

  const [allowWrite, setAllowWrite] = useState(
    () => initialScopes.has("mcp:write") || initialScopes.size === 0
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const redirectHost = useMemo(() => {
    try {
      return new URL(redirectUri).host;
    } catch {
      return "";
    }
  }, [redirectUri]);

  const isInvalidRequest = !clientId || !redirectUri || !codeChallenge;

  const performRedirect = (targetUrl) => {
    if (typeof onRedirect === "function") {
      onRedirect(targetUrl);
      return;
    }
    window.location.assign(targetUrl);
  };

  const handleSignIn = async () => {
    setError(null);
    try {
      await Promise.resolve(signInWithGoogle());
    } catch (err) {
      setError(err?.message || "Nie udało się zalogować przez Google.");
    }
  };

  const handleLogout = async () => {
    setError(null);
    try {
      await Promise.resolve(logout());
    } catch (err) {
      setError(err?.message || "Nie udało się wylogować.");
    }
  };

  const handleApprove = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      const grantedScope = allowWrite ? "mcp:read mcp:write" : "mcp:read";
      const result = await apiService.approveMcpOAuth({
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: grantedScope,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: codeChallengeMethod,
        resource,
      });

      if (!result?.redirectUrl || !isAllowedRedirectUri(result.redirectUrl)) {
        throw new Error("Serwer nie zwrócił adresu przekierowania OAuth.");
      }
      performRedirect(result.redirectUrl);
    } catch (err) {
      const status = err?.response?.status;
      if (status === 401 || status === 403) {
        setError(
          `Konto ${activeUser?.email || ""} nie ma uprawnień do korzystania z GetTask3 API.`
        );
      } else {
        setError(
          err?.response?.data?.error_description ||
            err?.message ||
            "Nie udało się zatwierdzić dostępu OAuth."
        );
      }
      setIsSubmitting(false);
    }
  };

  const handleDeny = () => {
    const deniedUrl = buildDeniedRedirectUrl(redirectUri, state);
    if (deniedUrl) {
      performRedirect(deniedUrl);
    } else {
      setError("Nieprawidłowy adres redirect_uri.");
    }
  };

  return (
    <Box
      data-testid="oauth-consent-page"
      sx={{
        minHeight: "100vh",
        backgroundColor: "#f4f6f8",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        p: 2,
        boxSizing: "border-box",
      }}
    >
      <Paper
        elevation={2}
        sx={{
          width: "100%",
          maxWidth: 460,
          p: 3.5,
          borderRadius: "12px",
          border: "1px solid #e2e8f0",
          boxSizing: "border-box",
        }}
      >
        {/* Header */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 2 }}>
          <Box
            sx={{
              width: 36,
              height: 36,
              borderRadius: "8px",
              backgroundColor: "#eef2ff",
              border: "1px solid #c7d2fe",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
              flexShrink: 0,
            }}
          >
            <img
              src={`${process.env.PUBLIC_URL}/icons/icon-192.png`}
              alt="GetTask3"
              style={{ width: 28, height: 28, objectFit: "contain", display: "block" }}
            />
          </Box>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.2, color: "#1e293b" }}>
              Autoryzacja GetTask3 MCP
            </Typography>
            <Typography variant="caption" sx={{ color: "#64748b" }}>
              OAuth 2.1 + PKCE
            </Typography>
          </Box>
        </Box>

        <Divider sx={{ mb: 2.5 }} />

        {isInvalidRequest ? (
          <Alert severity="error">
            Brakuje wymaganych parametrów OAuth (<code>client_id</code>, <code>redirect_uri</code>{" "}
            lub <code>code_challenge</code>). Uruchom logowanie ponownie z klienta MCP (np. Jetski
            lub Claude).
          </Alert>
        ) : authLoading ? (
          <Box
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              py: 4,
              gap: 1.5,
            }}
          >
            <CircularProgress size={28} />
            <Typography variant="body2" color="text.secondary">
              Sprawdzanie sesji Google / Firebase...
            </Typography>
          </Box>
        ) : !activeUser ? (
          <Box sx={{ textAlign: "center", py: 1 }}>
            <Box sx={{ mb: 1, display: "flex", justifyContent: "center" }}>
              <MdLockOutline size={40} color="#1976d2" aria-hidden="true" />
            </Box>
            <Typography variant="body1" sx={{ mb: 1, fontWeight: 500, color: "#1e293b" }}>
              Aplikacja <strong>{clientName}</strong> prosi o dostęp do Twoich zadań w GetTask3.
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              Najpierw zaloguj się na swoje konto GetTask3, aby zatwierdzić dostęp.
            </Typography>
            {error && (
              <Alert severity="error" sx={{ mb: 2, textAlign: "left" }}>
                {error}
              </Alert>
            )}
            <Button
              variant="contained"
              color="primary"
              fullWidth
              size="large"
              onClick={handleSignIn}
            >
              Zaloguj się przez Google
            </Button>
          </Box>
        ) : (
          <Box>
            <Typography variant="body1" sx={{ mb: 1.5, color: "#1e293b" }}>
              Aplikacja <strong>{clientName}</strong> chce uzyskać dostęp do Twojego konta{" "}
              <strong>GetTask3</strong>.
            </Typography>

            <Box
              sx={{
                backgroundColor: "#f8fafc",
                border: "1px solid #e2e8f0",
                borderRadius: "8px",
                p: 1.5,
                mb: 2,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 1,
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="caption" sx={{ color: "#64748b", display: "block" }}>
                  Zalogowane konto
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ fontWeight: 600, color: "#0f172a", wordBreak: "break-all" }}
                >
                  {activeUser.email}
                </Typography>
              </Box>
              <Button size="small" variant="text" onClick={handleLogout} disabled={isSubmitting}>
                Zmień konto
              </Button>
            </Box>

            <Typography variant="subtitle2" sx={{ mb: 1, color: "#334155", fontWeight: 600 }}>
              Zakres uprawnień:
            </Typography>

            <Box
              sx={{
                display: "flex",
                flexDirection: "column",
                gap: 0.5,
                pl: 0.5,
                mb: 2,
              }}
            >
              <FormControlLabel
                control={<Checkbox checked disabled size="small" />}
                label={
                  <Typography variant="body2" sx={{ color: "#334155" }}>
                    <strong>Odczyt</strong> (<code>mcp:read</code>) — drzewo zadań, inboxy,
                    wyszukiwanie i statystyki 7-dniowe
                  </Typography>
                }
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={allowWrite}
                    onChange={(e) => setAllowWrite(e.target.checked)}
                    size="small"
                    disabled={isSubmitting}
                    inputProps={{ "data-testid": "scope-write-checkbox" }}
                  />
                }
                label={
                  <Typography variant="body2" sx={{ color: "#334155" }}>
                    <strong>Zapis</strong> (<code>mcp:write</code>) — tworzenie, edycja,
                    przenoszenie, kończenie i usuwanie zadań oraz inboxów
                  </Typography>
                }
              />
            </Box>

            {redirectHost && (
              <Typography variant="caption" sx={{ color: "#64748b", display: "block", mb: 2 }}>
                Po zatwierdzeniu nastąpi przekierowanie z powrotem do:{" "}
                <strong>{redirectHost}</strong>
              </Typography>
            )}

            {error && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {error}
              </Alert>
            )}

            <Box sx={{ display: "flex", gap: 1.5, mt: 1 }}>
              <Button
                variant="outlined"
                color="inherit"
                fullWidth
                onClick={handleDeny}
                disabled={isSubmitting}
              >
                Odrzuć
              </Button>
              <Button
                variant="contained"
                color="primary"
                fullWidth
                startIcon={
                  isSubmitting ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : (
                    <MdCheckCircleOutline size={18} aria-hidden="true" />
                  )
                }
                onClick={handleApprove}
                disabled={isSubmitting}
              >
                {isSubmitting ? "Autoryzowanie..." : "Zezwól"}
              </Button>
            </Box>
          </Box>
        )}
      </Paper>
    </Box>
  );
}
