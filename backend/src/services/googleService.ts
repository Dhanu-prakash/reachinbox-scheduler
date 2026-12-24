import { prisma } from "../config/prisma";
import { DEMO_SENDER_EMAIL, mailSimulated } from "./mailService";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL =
  "https://openidconnect.googleapis.com/v1/userinfo";

export function getGoogleOAuthUrl(state: string) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
    response_type: "code",
    scope: "openid email profile",
    access_type: "offline",
    prompt: "consent",
    state,
  });

  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeGoogleCode(code: string) {
  const body = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID!,
    client_secret: process.env.GOOGLE_CLIENT_SECRET!,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
    grant_type: "authorization_code",
  });

  const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  const tokenData = await tokenResponse.json();

  if (!tokenResponse.ok || !tokenData.access_token) {
    console.error("Google token exchange rejected", {
      httpStatus: tokenResponse.status,
      oauthError:
        typeof tokenData.error === "string" ? tokenData.error : "unknown_error",
      oauthErrorDescription:
        typeof tokenData.error_description === "string"
          ? tokenData.error_description.slice(0, 500)
          : "",
      clientIdConfigured: Boolean(process.env.GOOGLE_CLIENT_ID),
      clientSecretConfigured: Boolean(process.env.GOOGLE_CLIENT_SECRET),
      redirectUriConfigured: Boolean(process.env.GOOGLE_REDIRECT_URI),
    });
    throw new Error("Google token exchange failed");
  }

  const userResponse = await fetch(GOOGLE_USERINFO_URL, {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
    },
  });

  const googleUser = await userResponse.json();

  if (!userResponse.ok || !googleUser.sub || !googleUser.email) {
    console.error("Google user info request failed", {
      httpStatus: userResponse.status,
      responseValid: Boolean(googleUser.sub && googleUser.email),
    });
    throw new Error("Failed to retrieve Google user information");
  }

  const user = await prisma.user.upsert({
    where: {
      googleId: googleUser.sub,
    },
    update: {
      name: googleUser.name || googleUser.email,
      email: googleUser.email,
      avatarUrl: googleUser.picture || null,
    },
    create: {
      googleId: googleUser.sub,
      name: googleUser.name || googleUser.email,
      email: googleUser.email,
      avatarUrl: googleUser.picture || null,
    },
  });

  const smtpUser =
    process.env.SMTP_USER?.trim() || (mailSimulated ? DEMO_SENDER_EMAIL : "");
  if (smtpUser) {
    const sender = await prisma.sender.findFirst({
      where: {
        userId: user.id,
        email: smtpUser,
      },
    });

    if (!sender) {
      await prisma.sender.create({
        data: {
          userId: user.id,
          email: smtpUser,
        },
      });
    }
  }

  return user;
}
