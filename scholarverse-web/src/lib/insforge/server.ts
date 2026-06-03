import "server-only";

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { createClient, type UserSchema } from "@insforge/sdk";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

const ACCESS_COOKIE = "scholarverse-access-token";
const REFRESH_COOKIE = "scholarverse-refresh-token";

type ProjectConfig = {
  api_key?: string;
  oss_host?: string;
};

type SessionCookies = {
  accessToken: string | null;
  refreshToken: string | null;
};

export type AuthenticatedSession = {
  accessToken: string;
  refreshToken: string | null;
  refreshed: boolean;
  user: UserSchema;
};

function readProjectConfig(): ProjectConfig {
  if (process.env.NODE_ENV === "production") {
    return {};
  }

  const candidates = [
    path.resolve(/* turbopackIgnore: true */ process.cwd(), ".insforge/project.json"),
    path.resolve(/* turbopackIgnore: true */ process.cwd(), "../.insforge/project.json"),
  ];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) {
      continue;
    }

    try {
      return JSON.parse(readFileSync(candidate, "utf-8")) as ProjectConfig;
    } catch {
      return {};
    }
  }

  return {};
}

function resolveServerConfig() {
  const projectConfig = readProjectConfig();

  return {
    anonKey:
      process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY ??
      process.env.INSFORGE_ANON_KEY ??
      "",
    apiKey:
      process.env.INSFORGE_API_KEY ??
      projectConfig.api_key ??
      "",
    baseUrl:
      process.env.NEXT_PUBLIC_INSFORGE_URL ??
      process.env.INSFORGE_URL ??
      projectConfig.oss_host ??
      "",
  };
}

export function isInsforgeConfigured() {
  const config = resolveServerConfig();

  return Boolean(config.baseUrl && config.anonKey);
}

export function createAdminInsforgeClient() {
  const config = resolveServerConfig();

  if (!config.baseUrl || !config.apiKey) {
    throw new Error("InsForge admin credentials are not configured.");
  }

  return createClient({
    anonKey: config.anonKey || undefined,
    baseUrl: config.baseUrl,
    headers: {
      "x-api-key": config.apiKey,
    },
    isServerMode: true,
  });
}

export function createServerInsforgeClient(accessToken?: string | null) {
  const config = resolveServerConfig();

  if (!config.baseUrl || !config.anonKey) {
    return null;
  }

  const client = createClient({
    anonKey: config.anonKey,
    baseUrl: config.baseUrl,
    isServerMode: true,
  });

  if (accessToken) {
    client.setAccessToken(accessToken);
  }

  return client;
}

export async function readSessionCookies(): Promise<SessionCookies> {
  const cookieStore = await cookies();

  return {
    accessToken: cookieStore.get(ACCESS_COOKIE)?.value ?? null,
    refreshToken: cookieStore.get(REFRESH_COOKIE)?.value ?? null,
  };
}

async function refreshAuthenticatedSession(
  refreshToken: string,
): Promise<AuthenticatedSession | null> {
  const refreshClient = createServerInsforgeClient();

  if (!refreshClient) {
    return null;
  }

  const refreshed = await refreshClient.auth.refreshSession({ refreshToken });

  if (refreshed.error || !refreshed.data?.accessToken) {
    return null;
  }

  const userClient = createServerInsforgeClient(refreshed.data.accessToken);

  if (!userClient) {
    return null;
  }

  const currentUser = await userClient.auth.getCurrentUser();

  if (currentUser.error || !currentUser.data.user) {
    return null;
  }

  return {
    accessToken: refreshed.data.accessToken,
    refreshToken: refreshed.data.refreshToken ?? refreshToken,
    refreshed: true,
    user: currentUser.data.user,
  };
}

export async function getOptionalAuthenticatedSession() {
  const { accessToken, refreshToken } = await readSessionCookies();
  const client = createServerInsforgeClient(accessToken);

  if (!client) {
    return null;
  }

  if (accessToken) {
    const currentUser = await client.auth.getCurrentUser();

    if (!currentUser.error && currentUser.data.user) {
      return {
        accessToken,
        refreshToken,
        refreshed: false,
        user: currentUser.data.user,
      } satisfies AuthenticatedSession;
    }
  }

  if (!refreshToken) {
    return null;
  }

  return refreshAuthenticatedSession(refreshToken);
}

function baseCookieOptions() {
  return {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
  };
}

export function applySessionCookies(
  response: NextResponse,
  session: Pick<AuthenticatedSession, "accessToken" | "refreshToken">,
) {
  response.cookies.set(ACCESS_COOKIE, session.accessToken, baseCookieOptions());

  if (session.refreshToken) {
    response.cookies.set(
      REFRESH_COOKIE,
      session.refreshToken,
      baseCookieOptions(),
    );
  }
}

export function clearSessionCookies(response: NextResponse) {
  response.cookies.set(ACCESS_COOKIE, "", {
    ...baseCookieOptions(),
    maxAge: 0,
  });
  response.cookies.set(REFRESH_COOKIE, "", {
    ...baseCookieOptions(),
    maxAge: 0,
  });
}
