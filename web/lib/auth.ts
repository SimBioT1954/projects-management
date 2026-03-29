import { createHash, randomBytes } from "node:crypto";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Context, MiddlewareHandler } from "hono";
import type { AppConfig } from "../config";
import type { AppDb, AuthUser } from "../db";

function hashToken(config: AppConfig, token: string) {
  return createHash("sha256").update(config.sessionSecret).update(token).digest("hex");
}

function normalizeRedirect(target?: string | null) {
  if (!target || !target.startsWith("/")) {
    return "/";
  }
  return target;
}

function secureCookieOptions(config: AppConfig, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "Lax" as const,
    path: "/",
    secure: config.secureCookies,
    maxAge: maxAgeSeconds,
  };
}

export function createAuthService(config: AppConfig, db: AppDb) {
  function isGithubConfigured() {
    return Boolean(config.githubClientId && config.githubClientSecret);
  }

  function allowlistUser(user: { login: string }) {
    if (config.githubAllowedUsers.length === 0) {
      return true;
    }

    return config.githubAllowedUsers.some((value) => value.toLowerCase() === user.login.toLowerCase());
  }

  function getAuthenticatedUser(c: Context) {
    const cookie = getCookie(c, config.sessionCookieName);
    if (!cookie) {
      return null;
    }

    const session = db.getAuthSession(hashToken(config, cookie));
    return session?.user ?? null;
  }

  async function startGithubLogin(c: Context) {
    if (!isGithubConfigured()) {
      return c.text("GitHub OAuth is not configured.", 503);
    }

    const state = randomBytes(24).toString("hex");
    const redirectTo = normalizeRedirect(c.req.query("redirectTo"));
    db.createOauthState(state, redirectTo);

    const url = new URL("https://github.com/login/oauth/authorize");
    url.searchParams.set("client_id", config.githubClientId!);
    url.searchParams.set("redirect_uri", `${config.baseUrl}/auth/callback`);
    url.searchParams.set("scope", "read:user");
    url.searchParams.set("state", state);

    return c.redirect(url.toString());
  }

  async function handleGithubCallback(c: Context) {
    const code = c.req.query("code");
    const state = c.req.query("state");

    if (!code || !state) {
      return c.text("Missing GitHub OAuth parameters.", 400);
    }

    const oauthState = db.takeOauthState(state);
    if (!oauthState) {
      return c.text("Invalid or expired OAuth state.", 400);
    }

    if (!isGithubConfigured()) {
      return c.text("GitHub OAuth is not configured.", 503);
    }

    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: config.githubClientId,
        client_secret: config.githubClientSecret,
        code,
        redirect_uri: `${config.baseUrl}/auth/callback`,
        state,
      }),
    });

    if (!tokenResponse.ok) {
      return c.text("GitHub token exchange failed.", 502);
    }

    const tokenPayload = (await tokenResponse.json()) as { access_token?: string; error_description?: string };
    if (!tokenPayload.access_token) {
      return c.text(tokenPayload.error_description ?? "GitHub did not return an access token.", 502);
    }

    const userResponse = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${tokenPayload.access_token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "projects-management-web",
      },
    });

    if (!userResponse.ok) {
      return c.text("GitHub user lookup failed.", 502);
    }

    const githubUser = (await userResponse.json()) as { login: string; name?: string; avatar_url?: string };
    if (!allowlistUser(githubUser)) {
      return c.text(`GitHub user ${githubUser.login} is not allowlisted.`, 403);
    }

    const rawToken = randomBytes(32).toString("base64url");
    const hashedToken = hashToken(config, rawToken);
    const expiresAt = new Date(Date.now() + config.sessionTtlDays * 24 * 60 * 60 * 1000).toISOString();

    db.createAuthSession(
      hashedToken,
      {
        login: githubUser.login,
        displayName: githubUser.name || githubUser.login,
        avatarUrl: githubUser.avatar_url,
      },
      expiresAt,
    );

    setCookie(
      c,
      config.sessionCookieName,
      rawToken,
      secureCookieOptions(config, config.sessionTtlDays * 24 * 60 * 60),
    );

    return c.redirect(normalizeRedirect(oauthState.redirect_to));
  }

  function logout(c: Context) {
    const cookie = getCookie(c, config.sessionCookieName);
    if (cookie) {
      db.deleteAuthSession(hashToken(config, cookie));
    }
    deleteCookie(c, config.sessionCookieName, {
      path: "/",
    });
    return c.json({ ok: true });
  }

  function loginPageEnabled() {
    return config.authMode === "disabled" || config.allowDevLogin;
  }

  function devLogin(c: Context) {
    if (!loginPageEnabled()) {
      return c.text("Dev login is disabled.", 403);
    }

    const login = config.githubAllowedUsers[0] || "local-dev";
    const rawToken = randomBytes(32).toString("base64url");
    const hashedToken = hashToken(config, rawToken);
    const expiresAt = new Date(Date.now() + config.sessionTtlDays * 24 * 60 * 60 * 1000).toISOString();

    db.createAuthSession(
      hashedToken,
      {
        login,
        displayName: login,
      },
      expiresAt,
    );

    setCookie(
      c,
      config.sessionCookieName,
      rawToken,
      secureCookieOptions(config, config.sessionTtlDays * 24 * 60 * 60),
    );

    return c.redirect("/");
  }

  const requireAuth: MiddlewareHandler = async (c, next) => {
    const user = getAuthenticatedUser(c);
    if (!user) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    c.set("user", user);
    await next();
  };

  return {
    getAuthenticatedUser,
    startGithubLogin,
    handleGithubCallback,
    logout,
    devLogin,
    requireAuth,
    githubConfigured: isGithubConfigured,
  };
}

export type AuthService = ReturnType<typeof createAuthService>;

declare module "hono" {
  interface ContextVariableMap {
    user: AuthUser;
  }
}
