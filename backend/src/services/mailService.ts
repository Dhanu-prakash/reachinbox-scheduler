import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";

// Demo mode for hosts that block SMTP: nothing is delivered.
export const mailSimulated = process.env.MAIL_MODE === "simulate";
export const DEMO_SENDER_EMAIL = "demo-sender@example.com";

type SenderIdentity = {
  email: string;
};

type SmtpSenderConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from?: string;
};

function getConfiguredSenders(): Record<string, SmtpSenderConfig> {
  const raw = process.env.SMTP_SENDERS;
  if (!raw) return {};

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error();
    }

    return Object.fromEntries(
      Object.entries(parsed).map(([email, config]) => [
        email.trim().toLowerCase(),
        config as SmtpSenderConfig,
      ])
    );
  } catch {
    throw new Error("SMTP_SENDERS must contain a valid JSON object");
  }
}

const configuredSenders = getConfiguredSenders();
const hasSenderMapping = Boolean(process.env.SMTP_SENDERS?.trim());

function getSmtpConfig(senderEmail: string): SmtpSenderConfig {
  const normalizedEmail = senderEmail.trim().toLowerCase();
  const mappedConfig = configuredSenders[normalizedEmail];

  if (mappedConfig) {
    if (
      !mappedConfig.host ||
      !Number.isFinite(Number(mappedConfig.port)) ||
      !mappedConfig.user ||
      !mappedConfig.pass
    ) {
      throw new Error("SMTP configuration is incomplete for selected sender");
    }

    return {
      ...mappedConfig,
      port: Number(mappedConfig.port),
      secure: Boolean(mappedConfig.secure),
    };
  }

  // Legacy single-sender mode remains limited to its configured auth identity.
  if (
    !hasSenderMapping &&
    normalizedEmail === process.env.SMTP_USER?.trim().toLowerCase() &&
    process.env.SMTP_HOST &&
    process.env.SMTP_PORT &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS
  ) {
    return {
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT),
      secure: process.env.SMTP_SECURE === "true",
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
      from: process.env.SMTP_FROM,
    };
  }

  throw new Error("No SMTP configuration found for selected sender");
}

export async function sendEmail(
  to: string,
  subject: string,
  body: string,
  sender: SenderIdentity
): Promise<{ messageId: string }> {
  if (mailSimulated) {
    const messageId = `<simulated-${randomUUID()}@example.com>`;
    console.log("Email simulated (not delivered):", messageId);
    return { messageId };
  }

  const smtpConfig = getSmtpConfig(sender.email);
  const transporter = nodemailer.createTransport({
    host: smtpConfig.host,
    port: smtpConfig.port,
    secure: smtpConfig.secure,
    auth: {
      user: smtpConfig.user,
      pass: smtpConfig.pass,
    },
  });

  const info = await transporter.sendMail({
    from: smtpConfig.from || sender.email,
    to,
    subject,
    text: body,
  });

  console.log("Email sent:", info.messageId);
  console.log("Preview URL:", nodemailer.getTestMessageUrl(info));

  return info;
}
