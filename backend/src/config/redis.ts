import IORedis from "ioredis";

export const redis = process.env.REDIS_URL
  ? new IORedis(process.env.REDIS_URL, {
      // BullMQ workers refuse connections that limit retries.
      maxRetriesPerRequest: null,
    })
  : new IORedis({
      host: process.env.REDIS_HOST || "localhost",
      port: Number(process.env.REDIS_PORT) || 6379,
      password: process.env.REDIS_PASSWORD || undefined,
      maxRetriesPerRequest: null,
    });

redis.on("connect", () => {
  console.log("Redis connected");
});

redis.on("error", (error) => {
  console.error("Redis error:", error);
});
