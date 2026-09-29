import { Router } from "express";
import { prisma } from "../config/prisma.js";
import { searchEmails } from "../services/elasticsearchService.js";
import {
  authMiddleware,
  AuthenticatedRequest,
} from "../middleware/authMiddleware.js";

const router = Router();

router.get(
  "/",
  authMiddleware,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const view = String(req.query.view || "");
      if (!userId) {
        return res.status(401).json({
          success: false,
          error: "Authentication required",
        });
      }
      if (view !== "scheduled" && view !== "sent") {
        return res.status(400).json({
          success: false,
          error: "view must be scheduled or sent",
        });
      }

      const emails = await prisma.email.findMany({
        where: {
          campaign: { userId },
          status:
            view === "scheduled"
              ? { in: ["SCHEDULED", "PROCESSING"] }
              : { in: ["SENT", "FAILED"] },
        },
        orderBy:
          view === "scheduled"
            ? { scheduledAt: "asc" }
            : { updatedAt: "desc" },
        take: 200,
        select: {
          id: true,
          recipient: true,
          subject: true,
          scheduledAt: true,
          sentAt: true,
          status: true,
        },
      });

      return res.json({ success: true, emails });
    } catch {
      return res.status(500).json({
        success: false,
        error: "Failed to load emails",
      });
    }
  }
);

router.get(
  "/search",
  authMiddleware,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const query = String(req.query.q || "").trim();

      if (!userId) {
        return res.status(401).json({
          success: false,
          error: "Authentication required",
        });
      }

      if (!query) {
        return res.status(400).json({
          success: false,
          error: "Search query is required",
        });
      }

      const results = await searchEmails(userId, query);

      return res.json({
        success: true,
        results,
      });
    } catch (error) {
      console.error("Email search failed:", error);

      return res.status(500).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Email search failed",
      });
    }
  }
);

export default router;
