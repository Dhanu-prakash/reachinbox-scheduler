import { Client } from "@elastic/elasticsearch";
import { prisma } from "../config/prisma";

export const elasticsearch = new Client({
  node: process.env.ELASTICSEARCH_URL || "http://localhost:9200",
});

const EMAIL_INDEX = "emails";

// Without ELASTICSEARCH_URL, indexing is skipped and search uses PostgreSQL.
const elasticsearchEnabled = Boolean(process.env.ELASTICSEARCH_URL?.trim());

export async function ensureEmailIndex() {
  const exists = await elasticsearch.indices.exists({
    index: EMAIL_INDEX,
  });

  if (!exists) {
    await elasticsearch.indices.create({
      index: EMAIL_INDEX,
    });

    console.log(
      `Elasticsearch index "${EMAIL_INDEX}" created`
    );
  }
}

export async function indexEmail(email: {
  userId: string;
  id: string;
  campaignId: string;
  senderId: string;
  recipient: string;
  subject: string;
  body: string;
  scheduledAt: Date;
  sentAt?: Date | null;
  status: string;
}) {
  if (!elasticsearchEnabled) return;

  // PostgreSQL is authoritative, so an indexing failure must never stop an
  // email from being sent or its status from being saved.
  try {
    await ensureEmailIndex();

    await elasticsearch.index({
      index: EMAIL_INDEX,
      id: email.id,
      document: {
        userId: email.userId,
        id: email.id,
        campaignId: email.campaignId,
        senderId: email.senderId,
        recipient: email.recipient,
        subject: email.subject,
        body: email.body,
        scheduledAt: email.scheduledAt,
        sentAt: email.sentAt ?? null,
        status: email.status,
      },
    });
  } catch (error) {
    console.error(
      `Failed to index email ${email.id}:`,
      error instanceof Error ? error.message : error
    );
    return;
  }

  console.log(
    `Email ${email.id} indexed in Elasticsearch`
  );
}

// --------------------------------------------------
// Rebuild Elasticsearch from PostgreSQL
// --------------------------------------------------

export async function rebuildEmailIndex() {
  const emails = await prisma.email.findMany({
    include: {
      campaign: {
        select: {
          userId: true,
        },
      },
    },
  });

  // Delete the index if it exists.
  const exists = await elasticsearch.indices.exists({
    index: EMAIL_INDEX,
  });

  if (exists) {
    await elasticsearch.indices.delete({
      index: EMAIL_INDEX,
    });
  }

  // Recreate it.
  await elasticsearch.indices.create({
    index: EMAIL_INDEX,
  });

  if (emails.length === 0) {
    console.log(
      "Elasticsearch rebuild complete. No emails found."
    );
    return;
  }

  const operations = emails.flatMap((email) => [
    {
      index: {
        _index: EMAIL_INDEX,
        _id: email.id,
      },
    },
    {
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
    },
  ]);

  const result = await elasticsearch.bulk({
    refresh: true,
    operations,
  });

  if (result.errors) {
    console.error(
      "Some Elasticsearch documents failed during rebuild."
    );
  }

  console.log(
    `Elasticsearch rebuild complete. Indexed ${emails.length} email(s).`
  );
}

// Returns the same shape as Elasticsearch hits so the API response is unchanged.
async function searchEmailsInPostgres(userId: string, query: string) {
  const contains = { contains: query, mode: "insensitive" as const };

  const emails = await prisma.email.findMany({
    where: {
      campaign: { userId },
      OR: [
        { recipient: contains },
        { subject: contains },
        { body: contains },
      ],
    },
    orderBy: { scheduledAt: "desc" },
    take: 10,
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
    },
  });

  return emails.map((email) => ({
    _id: email.id,
    _source: { userId, ...email },
  }));
}

export async function searchEmails(
  userId: string,
  query: string
) {
  if (!elasticsearchEnabled) {
    return searchEmailsInPostgres(userId, query);
  }

  await ensureEmailIndex();

  const result = await elasticsearch.search({
    index: EMAIL_INDEX,
    query: {
      bool: {
        must: [
          {
            multi_match: {
              query,
              fields: [
                "recipient",
                "subject",
                "body",
              ],
            },
          },
        ],
        filter: [
          {
            term: {
              "userId.keyword": userId,
            },
          },
        ],
      },
    },
  });

  return result.hits.hits;
}