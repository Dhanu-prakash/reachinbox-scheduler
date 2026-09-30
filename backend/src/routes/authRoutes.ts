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

    return res.json({
      success: true,
      authUrl: getGoogleOAuthUrl(state),
    });
  } catch {
    return res.status(503).json({
      success: false,
      error: "Unable to start Google sign-in",
    });
  }
});

router.get("/google/callback", async (req, res) => {
  try {
    const code = String(req.query.code || "");
    const state = String(req.query.state || "");
    const sessionToken = String(req.cookies?.oauth_google_session || "");

    if (!code || !state) {
      return res.status(400).json({
        success: false,
        error: "Invalid OAuth callback",
      });
    }

    const consumedState = await consumeOAuthState("google", state, sessionToken);
    res.clearCookie("oauth_google_session", { path: "/api/auth/google/callback" });
    if (!consumedState.valid) {
      return res.status(400).json({
        success: false,
        error: "Invalid or expired OAuth state",
      });
    }

    const user = await exchangeGoogleCode(code);

    const token = createAuthToken({
      userId: user.id,
      email: user.email,
    });

    res.cookie("auth_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });

    return res.redirect(
      `${process.env.FRONTEND_URL || "http://localhost:3000"}/dashboard`
    );
  } catch {
    console.error("Google authentication failed");

    return res.status(500).json({
      success: false,
      error: "Google authentication failed",
    });
  }
});

router.post("/logout", (_req, res) => {
  res.clearCookie("auth_token", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });

  return res.json({
    success: true,
    message: "Logged out successfully",
  });
});

export default router;
