import { redis } from "../config/redis";

const MIN_EMAIL_DELAY_MS =
  Number(process.env.MIN_EMAIL_DELAY_MS) || 2000;


type RateLimitResult = {
  allowed: boolean;
  waitMs: number;
  reason?: "MIN_DELAY" | "HOURLY_LIMIT";
};

const rateLimitScript = `
local hourlyKey = KEYS[1]
local lastSentKey = KEYS[2]

local now = tonumber(ARGV[1])
local minDelay = tonumber(ARGV[2])
local hourlyLimit = tonumber(ARGV[3])
local ttl = tonumber(ARGV[4])

local count = tonumber(redis.call("GET", hourlyKey) or "0")
local lastSent = tonumber(redis.call("GET", lastSentKey) or "0")

if count >= hourlyLimit then
    local currentHourEnd = tonumber(ARGV[5])
    return {0, currentHourEnd - now, 2}
end

if lastSent > 0 and (now - lastSent) < minDelay then
    return {0, minDelay - (now - lastSent), 1}
end

redis.call("INCR", hourlyKey)

if count == 0 then
    redis.call("EXPIRE", hourlyKey, ttl)
end

redis.call("SET", lastSentKey, now)

return {1, 0, 0}
`;

export async function checkRateLimit(
  userId: string,
  hourlyLimit: number
):

Promise<RateLimitResult> {
  const now = Date.now();

  const hourStart = new Date(now);
  hourStart.setMinutes(0, 0, 0);

  const hourKey = `${hourStart.getUTCFullYear()}${String(
    hourStart.getUTCMonth() + 1
  ).padStart(2, "0")}${String(hourStart.getUTCDate()).padStart(2, "0")}${String(
    hourStart.getUTCHours()
  ).padStart(2, "0")}`;

  const hourlyKey = `email:rate:${userId}:${hourKey}`;
  const lastSentKey = `email:last-sent:${userId}`;

  const hourEnd = hourStart.getTime() + 60 * 60 * 1000;

  const result = (await redis.eval(
    rateLimitScript,
    2,
    hourlyKey,
    lastSentKey,
    now,
    MIN_EMAIL_DELAY_MS,
    hourlyLimit,
    3600,
    hourEnd
  )) as [number, number, number];

  const [allowed, waitMs, reason] = result;

  if (allowed === 1) {
    return {
      allowed: true,
      waitMs: 0,
    };
  }

  return {
    allowed: false,
    waitMs: Math.max(100, Number(waitMs)),
    reason: reason === 2 ? "HOURLY_LIMIT" : "MIN_DELAY",
  };
}