import { Redis } from "@upstash/redis";
import { prisma } from "@/lib/prisma";
import {
  buildMessageContext,
  emitFlaggedMessageToModerators,
  runModerationCheck,
} from "@/lib/moderation";

export type ModerationJob = {
  messageId: number;
  chatId: number;
  userId: number;
  messageText: string;
  createdAt: string;
};

const QUEUE_KEY = "queue:moderation";
let redisClient: Redis | null = null;
let warnedMissingRedis = false;

function getRedisClient() {
  if (redisClient) {
    return redisClient;
  }
  try {
    redisClient = Redis.fromEnv();
  } catch (error) {
    if (!warnedMissingRedis) {
      console.warn("Moderation queue Redis not configured; running inline.", error);
      warnedMissingRedis = true;
    }
    redisClient = null;
  }
  return redisClient;
}

export async function enqueueModerationJob(job: ModerationJob): Promise<void> {
  const redis = getRedisClient();
  if (!redis) {
    await processModerationJob(job);
    return;
  }

  await redis.lpush(QUEUE_KEY, JSON.stringify(job));
}

export async function processModerationJob(job: ModerationJob): Promise<void> {
  const moderationResult = await runModerationCheck(job.messageText);
  if (!moderationResult) {
    return;
  }

  let updated;
  try {
    updated = await prisma.message.update({
      where: { id: job.messageId },
      data: {
        isFlagged: moderationResult.isFlagged,
        toxicityScore: moderationResult.score,
        toxicityCategory: moderationResult.category,
      },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            email: true,
          },
        },
      },
    });
  } catch (error) {
    console.error("Failed updating moderation result:", error);
    return;
  }

  if (!moderationResult.isFlagged) {
    return;
  }

  await prisma.flaggedMessage.upsert({
    where: { messageId: job.messageId },
    update: {
      toxicityCategory: moderationResult.category,
      confidence: moderationResult.score,
      flaggedById: null,
    },
    create: {
      messageId: job.messageId,
      userId: job.userId,
      toxicityCategory: moderationResult.category,
      confidence: moderationResult.score,
    },
  });

  const context = await buildMessageContext(job.chatId, 6);
  const senderLabel =
    updated.user?.username || updated.user?.email || `User ${job.userId}`;

  await emitFlaggedMessageToModerators({
    chatId: job.chatId,
    messageId: job.messageId,
    sender: senderLabel,
    senderId: job.userId,
    text: updated.messageText,
    score: moderationResult.score,
    category: moderationResult.category,
    timestamp: updated.createdAt.toISOString(),
    status: "pending",
    origin: "ai",
    aiSummary: moderationResult.summary,
    context,
  });
}
