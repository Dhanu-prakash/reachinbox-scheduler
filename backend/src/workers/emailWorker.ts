import "dotenv/config";

import { Worker, Job } from "bullmq";
import { redis } from "../config/redis";
import { prisma } from "../config/prisma";
import { sendEmail } from "../services/mailService";
import { checkRateLimit } from "../services/rateLimiter";
import { rescheduleEmail } from "../services/jobScheduler";
import { recoverScheduledEmails } from "../services/schedulerRecovery";
import { notifyRateLimit } from "../services/slackService";
import { indexEmail } from "../services/elasticsearchService";
import { statusAfterFailedAttempt } from "../services/emailRetryPolicy";

const worker = new Worker(
  "email-scheduler",
  async (job: Job) => {
    const { emailId } = job.data;

    console.log(`Processing email: ${emailId}`);

    const email = await prisma.email.findUnique({
      where: {
        id: emailId,
      },
      include: {
        campaign: true,
        sender: true,
      },
    });

    if (!email) {
      throw new Error(`Email ${emailId} not found`);
    }

    // Idempotency check
    if (email.status === "SENT") {
      console.log(`Email ${emailId} already sent. Skipping.`);
      await indexEmail({
        userId: email.campaign.userId,
        id: email.id,
        campaignId: email.campaignId,
        senderId: email.senderId,
        recipient: email.recipient,
        subject: email.subject,
        body: email.body,
        scheduledAt: email.scheduledAt,
        sentAt: email.sentAt,
        status: email.status,
      });
      return;
    }

    /*
     * IMPORTANT:
     * Check rate limits BEFORE changing the email to PROCESSING.
     *
     * If we are rate limited, the email remains SCHEDULED and is
     * simply placed back into the queue for later.
     */
    const limit = await checkRateLimit(
      email.campaign.userId,
      email.campaign.hourlyLimit
    );

    if (!limit.allowed) {
      console.log(
        `Email ${emailId} delayed because of ${limit.reason}`
      );

      if (limit.reason === "HOURLY_LIMIT") {
        try {
          await notifyRateLimit(
            email.campaign.userId,
            limit.waitMs
          );
        } catch {
          console.error("Failed to send Slack rate-limit notification");
        }
      }

      // Keep the email SCHEDULED in PostgreSQL and Elasticsearch.
      await rescheduleEmail(emailId, limit.waitMs);

      return {
        rescheduled: true,
        reason: limit.reason,
        waitMs: limit.waitMs,
      };
    }

    /*
     * Atomically claim the email.
     *
     * This prevents multiple workers from processing the same
     * SCHEDULED email simultaneously.
     */
    const claimedEmail = await prisma.email.updateMany({
      where: {
        id: emailId,
        status: "SCHEDULED",
      },
      data: {
        status: "PROCESSING",
        attempts: {
          increment: 1,
        },
      },
    });

    if (claimedEmail.count === 0) {
      const currentEmail = await prisma.email.findUnique({
        where: {
          id: emailId,
        },
      });

      if (currentEmail?.status === "SENT") {
        console.log(
          `Email ${emailId} was already sent by another worker.`
        );
        return;
      }

      if (currentEmail?.status === "PROCESSING") {
        console.log(
          `Email ${emailId} is already being processed.`
        );
        return;
      }

      throw new Error(
        `Unable to claim email ${emailId}`
      );
    }

    /*
     * Sync PROCESSING state to Elasticsearch.
     */
    const updatedEmail = await prisma.email.findUnique({
      where: {
        id: emailId,
      },
    });

    if (updatedEmail) {
      await indexEmail({
        userId: email.campaign.userId,
        id: updatedEmail.id,
        campaignId: updatedEmail.campaignId,
        senderId: updatedEmail.senderId,
        recipient: updatedEmail.recipient,
        subject: updatedEmail.subject,
        body: updatedEmail.body,
        scheduledAt: updatedEmail.scheduledAt,
        sentAt: updatedEmail.sentAt,
        status: updatedEmail.status,
      });
    }

    let info: Awaited<ReturnType<typeof sendEmail>>;
    try {
      info = await sendEmail(
        email.recipient,
        email.subject,
        email.body,
        email.sender
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown email error";
      const failureStatus = statusAfterFailedAttempt(
        job.attemptsMade,
        job.opts.attempts
      );

      // Keep the row claimable during BullMQ backoff; fail it only when
      // BullMQ has no attempts remaining.
      const failedAttemptEmail = await prisma.email.update({
        where: { id: emailId },
        data: {
          status: failureStatus,
          error: message,
        },
      });

      await indexEmail({
        userId: email.campaign.userId,
        id: failedAttemptEmail.id,
        campaignId: failedAttemptEmail.campaignId,
        senderId: failedAttemptEmail.senderId,
        recipient: failedAttemptEmail.recipient,
        subject: failedAttemptEmail.subject,
        body: failedAttemptEmail.body,
        scheduledAt: failedAttemptEmail.scheduledAt,
        sentAt: failedAttemptEmail.sentAt,
        status: failedAttemptEmail.status,
      });

      throw error;
    }

    /*
     * Mark as SENT only after SMTP succeeds.
     */
    const sentEmail = await prisma.email.update({
      where: {
        id: emailId,
      },
      data: {
        status: "SENT",
        sentAt: new Date(),
        error: null,
      },
    });

    /*
     * Sync SENT state to Elasticsearch.
     */
    await indexEmail({
      userId: email.campaign.userId,
      id: sentEmail.id,
      campaignId: sentEmail.campaignId,
      senderId: sentEmail.senderId,
      recipient: sentEmail.recipient,
      subject: sentEmail.subject,
      body: sentEmail.body,
      scheduledAt: sentEmail.scheduledAt,
      sentAt: sentEmail.sentAt,
      status: sentEmail.status,
    });

    console.log(
      `Email ${emailId} sent successfully`
    );

    return {
      success: true,
      messageId: info.messageId,
    };
  },
  {
    connection: redis,
    concurrency:
      Number(process.env.WORKER_CONCURRENCY) || 5,
  }
);

worker.on("error", (error) => {
  console.error("Email worker error:", error.message);
});

worker.on("completed", (job) => {
  console.log(`Job ${job.id} completed`);
});

worker.on("failed", (job, error) => {
  console.error(
    `Job ${job?.id} failed:`,
    error.message
  );
});

console.log(
  `Email worker started with concurrency ${
    Number(process.env.WORKER_CONCURRENCY) || 5
  }`
);

/*
 * Recover scheduled emails after worker startup.
 */
recoverScheduledEmails()
  .then(() => {
    console.log("Scheduled email recovery finished");
  })
  .catch((error) => {
    console.error(
      "Scheduled email recovery failed:",
      error
    );
  });
