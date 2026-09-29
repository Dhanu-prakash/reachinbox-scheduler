import { emailQueue } from "./emailQueue";

export async function rescheduleEmail(
  emailId: string,
  delayMs: number
) {
  const safeDelay = Math.max(100, Math.ceil(delayMs));

  const jobId = `${emailId}:retry:${Date.now()}`;

  await emailQueue.add(
    "send-email",
    {
      emailId,
    },
    {
      delay: safeDelay,
      jobId,
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
      removeOnComplete: true,
      removeOnFail: false,
    }
  );

  console.log(
    `Email ${emailId} rescheduled for ${safeDelay}ms later`
  );
}
