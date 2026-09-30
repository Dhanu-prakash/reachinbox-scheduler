import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { emailQueue } from "./emailQueue";
import { recoverScheduledEmails } from "./schedulerRecovery";
import { indexEmail } from "./elasticsearchService";

type Recipient = {
  email: string;
};

type CreateCampaignInput = {
  userId: string;
  senderId: string;
  subject: string;
  body: string;
  startTime: Date;
  delayMs: number;
  hourlyLimit: number;
  recipients: Recipient[];
};

export async function createCampaign(input: CreateCampaignInput) {
  const { campaign, emails } = await prisma.$transaction(
    async (transaction: Prisma.TransactionClient) => {
    const campaign = await transaction.campaign.create({
      data: {
        userId: input.userId,
        subject: input.subject,
        body: input.body,
        startTime: input.startTime,
        delayMs: input.delayMs,
        hourlyLimit: input.hourlyLimit,
      },
    });

    const emails = [];

    for (let i = 0; i < input.recipients.length; i++) {
      const recipient = input.recipients[i];
      const scheduledAt = new Date(
        input.startTime.getTime() + i * input.delayMs
      );

      emails.push(
        await transaction.email.create({
          data: {
            campaignId: campaign.id,
            senderId: input.senderId,
            recipient: recipient.email,
            subject: input.subject,
            body: input.body,
            scheduledAt,
            idempotencyKey: `${campaign.id}:${recipient.email}`,
          },
        })
      );
    }

    return { campaign, emails };
    }
  );

  try {
    for (const email of emails) {
      await indexEmail({
        userId: campaign.userId,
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
    }
  } catch {
    // PostgreSQL is authoritative; Elasticsearch can be rebuilt separately.
    console.error("Failed to index newly scheduled campaign emails");
  }

  // PostgreSQL is committed before any Redis/BullMQ operation. Recovery
  // reconciles jobs already added and fills in any that are still missing.
  try {
    for (const email of emails) {
      const delay = Math.max(
        0,
        email.scheduledAt.getTime() - Date.now()
      );

      await emailQueue.add(
        "send-email",
        { emailId: email.id },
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
    }
  } catch {
    console.error("Campaign jobs were not fully enqueued; running recovery");
    try {
      await recoverScheduledEmails();
    } catch {
      // The committed SCHEDULED rows remain available for startup recovery.
      console.error("Campaign job recovery failed; startup recovery will retry");
    }
  }

  return {
    campaign,
    emails,
  };
}
