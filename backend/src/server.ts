import "dotenv/config";

import app from "./app";
import { redis } from "./config/redis";

const PORT = Number(process.env.PORT) || 5000;

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

// For hosts without a separate worker service. Do not also run `npm run worker`.
if (process.env.RUN_WORKER_IN_API === "true") {
  import("./workers/emailWorker.js").catch((error) => {
    console.error("Failed to start email worker:", error);
    process.exit(1);
  });
}

redis
  .ping()
  .then((result) => {
    console.log("Redis ping:", result);
  })
  .catch((error) => {
    console.error("Redis connection failed:", error);
  });