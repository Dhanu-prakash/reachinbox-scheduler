import { Router } from "express";
import {
  disconnectSlack,
  exchangeSlackCode,
  getSlackConnectionStatus,
  getSlackOAuthUrl,
  setSlackNotificationChannel,
} from "../services/slackService";
import {
  authMiddleware,
  AuthenticatedRequest,
} from "../middleware/authMiddleware";
import {
  consumeOAuthState,
  createOAuthSessionToken,
  createOAuthState,
} from "../services/oauthStateService";

const router = Router();

router.get(
  "/connection",
  authMiddleware,
  async (req: AuthenticatedRequest, res) => {
    try {
      const status = await getSlackConnectionStatus(req.userId!);
      return res.json({ success: true, ...status });
    } catch {
      return res.status(500).json({
        success: false,
        error: "Failed to load Slack connection",
      });
    }
  }
);

router.post(
  "/connection/channel",
  authMiddleware,
  async (req: AuthenticatedRequest, res) => {
    const channelId = String(req.body?.channelId || "").trim();
    if (!channelId) {
      return res.status(400).json({
        success: false,
        error: "Slack channel ID is required",
      });
    }

    try {
      const updated = await setSlackNotificationChannel(
        req.userId!,
        channelId
      );
      if (!updated) {
        return res.status(404).json({
          success: false,
          error: "Slack is not connected",
        });
      }
      return res.json({ success: true });
    } catch {
      return res.status(500).json({
        success: false,
        error: "Failed to save Slack channel",
      });
    }
  }
);

router.delete(
  "/connection",
  authMiddleware,
  async (req: AuthenticatedRequest, res) => {
    try {
      await disconnectSlack(req.userId!);
      return res.json({ success: true });
    } catch {
      return res.status(500).json({
        success: false,
        error: "Failed to disconnect Slack",
      });
    }
  }
);

router.get(
  "/oauth",
  authMiddleware,
  async (req: AuthenticatedRequest, res) => {
    try {
      const sessionToken = createOAuthSessionToken();
      const state = await createOAuthState("slack", sessionToken, req.userId!);
      res.cookie("oauth_slack_session", sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 10 * 60 * 1000,
        path: "/api/slack/oauth/callback",
      });

      return res.json({
        success: true,
        url: getSlackOAuthUrl(state),
      });
    } catch {
      return res.status(503).json({
        success: false,
        error: "Failed to start Slack connection",
      });
    }
  }
);

router.get("/oauth/callback", async (req, res) => {
  try {
    const code = String(req.query.code || "");
    const state = String(req.query.state || "");
    const sessionToken = String(req.cookies?.oauth_slack_session || "");
    if (!code || !state) {
      return res.status(400).send("Missing Slack OAuth parameters");
    }

    const consumedState = await consumeOAuthState("slack", state, sessionToken);
    res.clearCookie("oauth_slack_session", {
      path: "/api/slack/oauth/callback",
    });
    if (!consumedState.valid || !consumedState.userId) {
      return res.status(400).send("Invalid or expired OAuth state");
    }

    await exchangeSlackCode(code, consumedState.userId);
    return res.redirect(
      `${process.env.FRONTEND_URL || "http://localhost:3000"}/dashboard`
    );
  } catch {
    console.error("Slack OAuth callback failed");
    return res.status(500).send("Slack connection failed. Please try again.");
  }
});

export default router;
