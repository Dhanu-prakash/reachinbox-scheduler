import { Router } from "express";

import { prisma } from "../config/prisma.js";
import { createAuthToken } from "../services/authService.js";
import {
  exchangeGoogleCode,
  getGoogleOAuthUrl,
} from "../services/googleService.js";
import {
  authMiddleware,
  AuthenticatedRequest,
} from "../middleware/authMiddleware.js";
import {
  consumeOAuthState,
  createOAuthSessionToken,
  createOAuthState,
} from "../services/oauthStateService.js";

const router = Router();
const secureCrossSiteCookies =
  process.env.NODE_ENV === "production" || Boolean(process.env.RAILWAY_PUBLIC_DOMAIN);

router.get(
  "/me",
  authMiddleware,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;

      if (!userId) {
        return res.status(401).json({
          success: false,
          error: "Authentication required",
        });
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          avatarUrl: true,
          createdAt: true,
        },
      });

      if (!user) {
        return res.status(404).json({
          success: false,
          error: "User not found",
        });
      }

      return res.json({
        success: true,
        user,
      });
    } catch (error) {
      console.error("Failed to get current user:", error);

      return res.status(500).json({
        success: false,
        error: "Failed to get current user",
      });
    }
  }
);

router.get("/google", async (_req, res) => {
  try {
    const sessionToken = createOAuthSessionToken();
    const state = await createOAuthState("google", sessionToken);
    res.cookie("oauth_google_session", sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 10 * 60 * 1000,
      path: "/api/auth/google/callback",
    });

    return res.redirect(getGoogleOAuthUrl(state));
  } catch {
    return res.status(503).json({
      success: false,
      error: "Unable to start Google sign-in",
    });
  }
});

router.get("/google/callback", async (req, res) => {
  let callbackStage = "read_callback";
  let codePresent = false;
  let oauthError = "";
  let oauthErrorDescription = "";
  let issuer = "";

  try {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    oauthError = typeof req.query.error === "string" ? req.query.error : "";
    oauthErrorDescription =
      typeof req.query.error_description === "string"
        ? req.query.error_description.slice(0, 500)
        : "";
    issuer = typeof req.query.iss === "string" ? req.query.iss : "";
    codePresent = Boolean(code);
    const sessionToken = String(req.cookies?.oauth_google_session || "");

    if (!state) {
      console.error("Google OAuth callback missing state", {
        codePresent,
        oauthError,
        oauthErrorDescription,
        issuerPresent: Boolean(issuer),
      });
      return res.status(400).json({
        success: false,
        error: "Invalid OAuth callback",
      });
    }

    callbackStage = "validate_state";
    const consumedState = await consumeOAuthState("google", state, sessionToken);
    res.clearCookie("oauth_google_session", { path: "/api/auth/google/callback" });
    if (!consumedState.valid) {
      return res.status(400).json({
        success: false,
        error: "Invalid or expired OAuth state",
      });
    }

    if (oauthError) {
      console.error("Google OAuth provider returned an error", {
        oauthError,
        oauthErrorDescription,
        codePresent,
        issuerPresent: Boolean(issuer),
      });
      return res.status(400).json({
        success: false,
        error: "Google sign-in was not completed",
      });
    }

    if (!codePresent) {
      console.error("Google OAuth callback missing code", {
        oauthError,
        oauthErrorDescription,
        issuerPresent: Boolean(issuer),
      });
      return res.status(400).json({
        success: false,
        error: "Invalid OAuth callback",
      });
    }

    callbackStage = "exchange_google_code_and_load_user";
    const user = await exchangeGoogleCode(code);

    callbackStage = "create_auth_token";
    const token = createAuthToken({
      userId: user.id,
      email: user.email,
    });

    res.cookie("auth_token", token, {
      httpOnly: true,
      secure: secureCrossSiteCookies,
      sameSite: secureCrossSiteCookies ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });

    return res.redirect(
      `${process.env.FRONTEND_URL || "http://localhost:3000"}/dashboard`
    );
  } catch (error) {
    console.error("Google authentication failed", {
      stage: callbackStage,
      failureType: error instanceof Error ? error.name : "UnknownError",
      codePresent,
      oauthError,
      oauthErrorDescription,
      issuerPresent: Boolean(issuer),
    });

    return res.status(500).json({
      success: false,
      error: "Google authentication failed",
    });
  }
});

router.post("/logout", (_req, res) => {
  res.clearCookie("auth_token", {
    httpOnly: true,
    secure: secureCrossSiteCookies,
    sameSite: secureCrossSiteCookies ? "none" : "lax",
    path: "/",
  });

  return res.json({
    success: true,
    message: "Logged out successfully",
  });
});

export default router;
