import { prisma } from "../config/prisma";
import { emailQueue } from "./emailQueue";
import { indexEmail } from "./elasticsearchService";

export async function recoverScheduledEmails() {
  const staleThreshold = new Date(
    Date.now() - 10 * 60 * 1000
  );

  // --------------------------------------------------
  // 1. Recover emails stuck in PROCESSING
  // --------------------------------------------------

  const staleProcessingEmails =
    await prisma.email.findMany({
      where: {
        status: "PROCESSING",
        updatedAt: {
          lt: staleThreshold,
        },
      },
      select: {
        id: true,
        campaignId: true,
        senderId: true,
        recipient: true,
        subject: true,
        body: true,
        scheduledAt: true,
        sentAt: true,
        status: true,
        campaign: {
          select: {
            userId: true,
          },
        },
      },
    });

  for (const email of staleProcessingEmails) {
    await prisma.email.update({
      where: {
        id: email.id,
      },
      data: {
        status: "SCHEDULED",
        error: "Recovered after worker interruption",
      },
    });

    // Keep Elasticsearch synchronized with PostgreSQL.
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
      status: "SCHEDULED",
    });

    console.log(
      `Reset stale PROCESSING email ${email.id}`
    );
  }

  if (staleProcessingEmails.length > 0) {
    console.log(
      `Reset ${staleProcessingEmails.length} stale PROCESSING email(s)`
    );
  }

  // --------------------------------------------------
  // 2. Find all scheduled emails
  // --------------------------------------------------

  const emails = await prisma.email.findMany({
    where: {
      status: "SCHEDULED",
    },
    select: {
      id: true,
      scheduledAt: true,
    },
  });

  let recovered = 0;

  // --------------------------------------------------
  // 3. Recover missing/failed BullMQ jobs
  // --------------------------------------------------

  for (const email of emails) {
    const existingJob = await emailQueue.getJob(
      email.id
    );

    if (existingJob) {
      const state = await existingJob.getState();

      // These states mean the job is still valid.
      if (
        state === "waiting" ||
        state === "delayed" ||
        state === "active" ||
        state === "prioritized"
      ) {
        continue;
      }

      // A failed job can safely be removed and recreated.
      if (state === "failed") {
        await existingJob.remove();

        console.log(
          `Removed failed BullMQ job for email ${email.id}`
        );
      }
    }

    const delay = Math.max(
      0,
      email.scheduledAt.getTime() - Date.now()
    );

    await emailQueue.add(
      "send-email",
      {
        emailId: email.id,
      },
      {
        delay,
        jobId: email.id,
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 2000,
        },
        removeOnComplete: true,
        removeOnFail: false,
      }
    );

    recovered++;

    console.log(
      `Recovered email ${email.id} with ${delay}ms delay`
    );
  }

  console.log(
    `Scheduler recovery complete. Recovered ${recovered} email(s).`
  );
}