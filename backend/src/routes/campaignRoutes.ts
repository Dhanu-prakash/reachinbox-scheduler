import { Router } from "express";

import { prisma } from "../config/prisma.js";
import {
  authMiddleware,
  AuthenticatedRequest,
} from "../middleware/authMiddleware.js";
import { createCampaign } from "../services/schedulerService.js";

const router = Router();

router.post(
  "/",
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

      const {
        subject,
        body,
        startTime,
        delayMs,
        hourlyLimit,
        senderId,
        recipients,
      } = req.body;

      if (
        typeof subject !== "string" ||
        subject.trim().length === 0 ||
        typeof body !== "string" ||
        body.trim().length === 0 ||
        typeof senderId !== "string" ||
        senderId.trim().length === 0
      ) {
        return res.status(400).json({
          success: false,
          error: "Subject, body, and sender are required",
        });
      }

      if (!Array.isArray(recipients) || recipients.length === 0) {
        return res.status(400).json({
          success: false,
          error: "At least one recipient is required",
        });
      }

      const normalizedRecipients: string[] = [];
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      for (const recipient of recipients as unknown[]) {
        if (typeof recipient !== "string") {
          return res.status(400).json({
            success: false,
            error: "Every recipient must be an email address",
          });
        }
        const normalized = recipient.trim().toLowerCase();
        if (!emailRegex.test(normalized)) {
          return res.status(400).json({
            success: false,
            error: `Invalid recipient email address: ${recipient}`,
          });
        }
        normalizedRecipients.push(normalized);
      }

      const uniqueRecipients = Array.from(new Set(normalizedRecipients));

      const delayMsValue = Number(delayMs ?? 2000);
      const minimumDelayMs = Number(process.env.MIN_EMAIL_DELAY_MS) || 2000;
      if (
        !Number.isFinite(delayMsValue) ||
        !Number.isInteger(delayMsValue) ||
        delayMsValue < minimumDelayMs
      ) {
        return res.status(400).json({
          success: false,
          error: `Minimum delay must be a whole number of at least ${minimumDelayMs}ms`,
        });
      }

      const hourlyLimitValue = Number(hourlyLimit ?? 200);
      if (
        !Number.isFinite(hourlyLimitValue) ||
        !Number.isInteger(hourlyLimitValue) ||
        hourlyLimitValue <= 0
      ) {
        return res.status(400).json({
          success: false,
          error: "Hourly limit must be a positive whole number",
        });
      }

      if (typeof startTime !== "string" || !startTime.trim()) {
        return res.status(400).json({
          success: false,
          error: "A valid start time is required",
        });
      }

      // Convert the frontend's ISO date string into a Date.
      const parsedStartTime = new Date(startTime);

      if (Number.isNaN(parsedStartTime.getTime())) {
        return res.status(400).json({
          success: false,
          error: "Invalid start time",
        });
      }

      if (parsedStartTime.getTime() <= Date.now()) {
        return res.status(400).json({
          success: false,
          error: "Start time must be in the future",
        });
      }

      // Make sure the sender belongs to the authenticated user.
      const sender = await prisma.sender.findFirst({
        where: {
          id: senderId,
          userId,
        },
      });

      if (!sender) {
        return res.status(403).json({
          success: false,
          error: "Sender does not belong to the authenticated user",
        });
      }

      const campaign = await createCampaign({
        userId,
        senderId,
        subject: subject.trim(),
        body: body.trim(),
        startTime: parsedStartTime,
        delayMs: delayMsValue,
        hourlyLimit: hourlyLimitValue,
        recipients: uniqueRecipients.map((email) => ({ email })),
      });

      return res.status(201).json({
        success: true,
        message: "Campaign scheduled successfully",
        campaign,
      });
    } catch (error) {
      console.error("Campaign creation failed:", error);

      return res.status(500).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Campaign creation failed",
      });
    }
  }
);

router.get(
  "/",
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

      const campaigns = await prisma.campaign.findMany({
        where: {
          userId,
        },
        orderBy: {
          createdAt: "desc",
        },
        take: 20,
        include: {
          emails: {
            select: {
              id: true,
              recipient: true,
              status: true,
              scheduledAt: true,
              sentAt: true,
              error: true,
            },
            orderBy: {
              scheduledAt: "asc",
            },
          },
        },
      });

      return res.json({
        success: true,
        campaigns,
      });
    } catch (error) {
      console.error(
        "Failed to load campaigns:",
        error
      );

      return res.status(500).json({
        success: false,
        error: "Failed to load campaigns",
      });
    }
  }
);

export default router;
