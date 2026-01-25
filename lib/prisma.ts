import { PrismaClient } from "@prisma/client";

const globalForPrisma = global as unknown as { prisma: PrismaClient };

const logLevels = (() => {
  if (process.env.PRISMA_LOG_LEVEL) {
    return process.env.PRISMA_LOG_LEVEL.split(",")
      .map((level) => level.trim())
      .filter(Boolean);
  }
  return process.env.NODE_ENV === "production"
    ? ["error", "warn"]
    : ["query", "error", "warn"];
})();

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: logLevels as Array<"query" | "info" | "warn" | "error">,
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
