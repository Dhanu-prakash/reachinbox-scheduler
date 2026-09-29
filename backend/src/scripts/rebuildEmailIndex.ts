import { prisma } from "../config/prisma";
import {
  elasticsearch,
  rebuildEmailIndex,
} from "../services/elasticsearchService";

async function main() {
  try {
    await rebuildEmailIndex();
  } catch {
    console.error("Elasticsearch index rebuild failed");
    process.exitCode = 1;
  } finally {
    await Promise.all([
      elasticsearch.close(),
      prisma.$disconnect(),
    ]);
  }
}

void main();
