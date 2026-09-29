import { Router } from "express";
import { prisma } from "../config/prisma.js";
import {
  authMiddleware,
  AuthenticatedRequest,
} from "../middleware/authMiddleware.js";

const router = Router();

router.get(
  "/stats",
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

      const [
        campaigns,
        scheduledEmails,
        sentEmails,
        failedEmails,
      ] = await Promise.all([
        prisma.campaign.count({
          where: { userId },
        }),

        prisma.email.count({
          where: {
            status: "SCHEDULED",
            campaign: {
              userId,
            },
          },
        }),

        prisma.email.count({
          where: {
            status: "SENT",
            campaign: {
              userId,
            },
          },
        }),

        prisma.email.count({
          where: {
            status: "FAILED",
            campaign: {
              userId,
            },
          },
        }),
      ]);

      return res.json({
        success: true,
        stats: {
          campaigns,
          scheduledEmails,
          sentEmails,
          failedEmails,
        },
      });
    } catch (error) {
      console.error("Failed to load dashboard stats:", error);

      return res.status(500).json({
        success: false,
        error: "Failed to load dashboard statistics",
      });
    }
  }
);

export default router;