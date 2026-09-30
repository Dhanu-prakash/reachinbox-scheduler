import express from "express";
import cors from "cors";
import { emailQueue } from "./services/emailQueue";
import campaignRoutes from "./routes/campaignRoutes";
import setupRoutes from "./routes/setupRoutes";
import slackRoutes from "./routes/slackRoutes";
import authRoutes from "./routes/authRoutes";
import emailRoutes from "./routes/emailRoutes";
import { serverAdapter } from "./config/bullBoard";
import cookieParser from "cookie-parser";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import senderRoutes from "./routes/senderRoutes.js";


const app = express();
const developmentToolsEnabled =
  !process.env.NODE_ENV || process.env.NODE_ENV === "development";
app.use(cookieParser());
app.use(
  cors({
    origin: [process.env.FRONTEND_URL, "http://localhost:3000"].filter(
      (origin): origin is string => Boolean(origin)
    ),
    credentials: true,
  })
);
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "reachinbox-scheduler",
  });
});

if (developmentToolsEnabled) {
  app.post("/api/test-queue", async (_req, res) => {
    const job = await emailQueue.add("test-email", {
      emailId: "database-email-id",
    });

    res.json({
      success: true,
      jobId: job.id,
    });
  });
}

app.use("/api/campaigns", campaignRoutes);

app.use("/api/senders", senderRoutes);

if (developmentToolsEnabled) {
  app.use("/api/setup", setupRoutes);
}

app.use("/api/slack", slackRoutes);

app.use("/api/auth", authRoutes);

app.use("/api/emails", emailRoutes);

if (developmentToolsEnabled) {
  app.use("/admin/queues", serverAdapter.getRouter());
}

app.use("/api/dashboard", dashboardRoutes);

export default app;
