import { Router } from "express";
import { prisma } from "../config/prisma.js";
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

      if (!userId) {
        return res.status(401).json({
          success: false,
          error: "Authentication required",
        });
      }

      const senders = await prisma.sender.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          email: true,
          createdAt: true,
        },
      });

      return res.json({
        success: true,
        senders,
      });
    } catch (error) {
      console.error("Failed to load senders:", error);

      return res.status(500).json({
        success: false,
        error: "Failed to load senders",
      });
    }
  }
);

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

      const email = String(req.body.email || "").trim().toLowerCase();

      if (!email) {
        return res.status(400).json({
          success: false,
          error: "Sender email is required",
        });
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!emailRegex.test(email)) {
        return res.status(400).json({
          success: false,
          error: "Invalid email address",
        });
      }

      const existingSender = await prisma.sender.findFirst({
        where: {
          userId,
          email,
        },
      });

      if (existingSender) {
        return res.status(409).json({
          success: false,
          error: "Sender already exists",
        });
      }

      const sender = await prisma.sender.create({
        data: {
          userId,
          email,
        },
        select: {
          id: true,
          email: true,
          createdAt: true,
        },
      });

      return res.status(201).json({
        success: true,
        sender,
      });
    } catch (error) {
      console.error("Failed to create sender:", error);

      return res.status(500).json({
        success: false,
        error: "Failed to create sender",
      });
    }
  }
);

export default router;