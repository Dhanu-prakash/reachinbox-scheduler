import { prisma } from "../config/prisma";
import { redis } from "../config/redis";

const SLACK_AUTHORIZE_URL = "https://slack.com/oauth/v2/authorize";
const SLACK_TOKEN_URL = "https://slack.com/api/oauth.v2.access";
const SLACK_POST_MESSAGE_URL = "https://slack.com/api/chat.postMessage";
const SLACK_REVOKE_URL = "https://slack.com/api/auth.revoke";

export function getSlackOAuthUrl(state: string) {
  const clientId = process.env.SLACK_CLIENT_ID;
  const redirectUri = process.env.SLACK_REDIRECT_URI;
  if (!clientId || !redirectUri) {
    throw new Error("Slack OAuth is not configured");
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "chat:write",
    state,
  });

  return `${SLACK_AUTHORIZE_URL}?${params.toString()}`;
}

export async function exchangeSlackCode(code: string, userId: string) {
  const clientId = process.env.SLACK_CLIENT_ID;
  const clientSecret = process.env.SLACK_CLIENT_SECRET;
  const redirectUri = process.env.SLACK_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("Slack OAuth is not configured");
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
  });

  const response = await fetch(SLACK_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await response.json();

  if (!response.ok || !data.ok || !data.access_token) {
    throw new Error("Slack OAuth failed");
  }

  const teamId = data.team?.id ?? null;
  const existingConnection = await prisma.slackConnection.findUnique({
    where: { userId },
    select: { teamId: true, notificationChannelId: true },
  });

  await prisma.slackConnection.upsert({
    where: { userId },
    update: {
      accessToken: data.access_token,
      teamId,
      teamName: data.team?.name ?? null,
      notificationChannelId:
        existingConnection && existingConnection.teamId === teamId
          ? existingConnection.notificationChannelId
          : null,
    },
    create: {
      userId,
      accessToken: data.access_token,
      teamId,
      teamName: data.team?.name ?? null,
    },
  });

  return data;
}

export async function sendSlackMessage(userId: string, text: string) {
  const connection = await prisma.slackConnection.findUnique({
    where: { userId },
  });

  if (!connection?.notificationChannelId) {
    throw new Error("Slack connection or notification channel is missing");
  }

  const response = await fetch(SLACK_POST_MESSAGE_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${connection.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      channel: connection.notificationChannelId,
      text,
    }),
  });
  const data = await response.json();

  if (!response.ok || !data.ok) {
    throw new Error(`Slack message failed: ${data.error ?? "Unknown error"}`);
  }

  return data;
}

export async function getSlackConnectionStatus(userId: string) {
  const connection = await prisma.slackConnection.findUnique({
    where: { userId },
    select: {
      teamName: true,
      notificationChannelId: true,
    },
  });

  return {
    connected: Boolean(connection),
    teamName: connection?.teamName ?? null,
    notificationChannelId: connection?.notificationChannelId ?? null,
  };
}

export async function setSlackNotificationChannel(
  userId: string,
  channelId: string
) {
  const connection = await prisma.slackConnection.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!connection) return false;

  await prisma.slackConnection.update({
    where: { userId },
    data: { notificationChannelId: channelId },
  });
  return true;
}

export async function disconnectSlack(userId: string) {
  const connection = await prisma.slackConnection.findUnique({
    where: { userId },
    select: { accessToken: true },
  });

  if (connection) {
    try {
      const response = await fetch(SLACK_REVOKE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: connection.accessToken }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        console.warn("Slack token revocation failed");
      }
    } catch {
      console.warn("Slack token revocation failed");
    }
  }

  await prisma.slackConnection.deleteMany({ where: { userId } });
}

export async function notifyRateLimit(userId: string, waitMs: number) {
  const connection = await prisma.slackConnection.findUnique({
    where: { userId },
    select: { notificationChannelId: true },
  });
  if (!connection?.notificationChannelId) return false;

  const now = Date.now();
  const hourStart = new Date(now);
  hourStart.setMinutes(0, 0, 0);

  const hourKey =
    `${hourStart.getUTCFullYear()}` +
    `${String(hourStart.getUTCMonth() + 1).padStart(2, "0")}` +
    `${String(hourStart.getUTCDate()).padStart(2, "0")}` +
    `${String(hourStart.getUTCHours()).padStart(2, "0")}`;
  const notificationKey = `slack:rate-limit-notified:${userId}:${hourKey}`;
  const hourEnd = hourStart.getTime() + 60 * 60 * 1000;
  const ttl = Math.max(60, Math.ceil((hourEnd - now) / 1000));

  const shouldNotify = await redis.set(
    notificationKey,
    "1",
    "EX",
    ttl,
    "NX"
  );
  if (shouldNotify !== "OK") return false;

  const waitMinutes = Math.ceil(waitMs / 60000);
  const message =
    `ReachInbox rate limit reached.\n` +
    `Emails have been rescheduled.\n` +
    `Estimated wait: ${waitMinutes} minute(s).`;

  try {
    await sendSlackMessage(userId, message);
    return true;
  } catch (error) {
    await redis.del(notificationKey);
    throw error;
  }
}
