import { randomBytes, timingSafeEqual } from "node:crypto";
import { redis } from "../config/redis.js";

const OAUTH_STATE_TTL_SECONDS = 10 * 60;

type OAuthProvider = "google" | "slack";

interface PendingOAuthState {
  provider: OAuthProvider;
  sessionToken: string;
  userId?: string;
}

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function createOAuthState(
  provider: OAuthProvider,
  sessionToken: string,
  userId?: string
): Promise<string> {
  const state = randomToken();
  const pending: PendingOAuthState = { provider, sessionToken, userId };

  await redis.set(
    `oauth:state:${state}`,
    JSON.stringify(pending),
    "EX",
    OAUTH_STATE_TTL_SECONDS,
    "NX"
  );

  return state;
}

export async function consumeOAuthState(
  provider: OAuthProvider,
  state: string,
  sessionToken: string
): Promise<{ valid: boolean; userId?: string }> {
  if (!state || !sessionToken) return { valid: false };

  // GETDEL makes validation one-time even when callbacks race.
  const value = await redis.getdel(`oauth:state:${state}`);
  if (!value) return { valid: false };

  let pending: PendingOAuthState;
  try {
    pending = JSON.parse(value) as PendingOAuthState;
  } catch {
    return { valid: false };
  }

  const storedSession = Buffer.from(pending.sessionToken || "");
  const suppliedSession = Buffer.from(sessionToken);
  const sessionMatches =
    storedSession.length === suppliedSession.length &&
    timingSafeEqual(storedSession, suppliedSession);

  if (pending.provider !== provider || !sessionMatches) return { valid: false };
  return { valid: true, userId: pending.userId };
}

export function createOAuthSessionToken(): string {
  return randomToken();
}
