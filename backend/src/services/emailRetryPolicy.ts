export function statusAfterFailedAttempt(
  attemptsMade: number,
  configuredAttempts?: number
): "SCHEDULED" | "FAILED" {
  const maxAttempts = Math.max(1, Number(configuredAttempts) || 1);
  return attemptsMade + 1 >= maxAttempts ? "FAILED" : "SCHEDULED";
}
