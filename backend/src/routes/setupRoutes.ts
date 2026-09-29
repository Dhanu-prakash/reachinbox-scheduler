import { Router } from "express";
import { prisma } from "../config/prisma";

const router = Router();

router.post("/test-user", async (_req, res) => {
  try {
    const user = await prisma.user.upsert({
      where: {
        googleId: "test-google-user",
      },
      update: {},
      create: {
        googleId: "test-google-user",
        name: "Test User",
        email: "test@reachinbox.local",
      },
    });

    const sender = await prisma.sender.findFirst({
      where: {
        userId: user.id,
      },
    });

    const finalSender =
      sender ??
      (await prisma.sender.create({
        data: {
          userId: user.id,
          email: process.env.SMTP_USER!,
        },
      }));

    res.json({
      success: true,
      user,
      sender: finalSender,
    });
  } catch (error) {
    console.error("Test setup failed:", error);

    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

export default router;