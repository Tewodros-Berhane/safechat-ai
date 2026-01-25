import { prisma } from "@/lib/prisma";
import type { MessageReadReceipt } from "@prisma/client";
import type { PaginationParams, PageResult } from "@/lib/pagination";

const userSelect = {
  id: true,
  username: true,
  profilePic: true,
  isPrivate: true,
  isOnline: true,
  lastSeen: true,
};

type RawUser = {
  id: number;
  username: string;
  profilePic: string | null;
  isPrivate: boolean;
  isOnline: boolean;
  lastSeen: Date | null;
};

type SerializedUser = {
  id: number;
  username: string;
  profilePic: string | null;
  isPrivate: boolean;
  isOnline: boolean;
  lastSeen: string | null;
};

export type MessageDTO = {
  id: number;
  chatId: number;
  userId: number;
  messageText: string;
  toxicityScore: number | null;
  toxicityCategory: string | null;
  emotion: string | null;
  isFlagged: boolean;
  createdAt: string;
  user?: SerializedUser;
  readReceipts: Array<{ userId: number; readAt: string }>;
};

const serializeUser = (user?: RawUser | null): SerializedUser | undefined =>
  user
    ? {
        ...user,
        lastSeen: user.lastSeen ? user.lastSeen.toISOString() : null,
      }
    : undefined;

const messageInclude = {
  user: { select: userSelect },
  readReceipts: {
    select: {
      userId: true,
      readAt: true,
    },
  },
};

export async function listMessagesPage(
  chatId: number,
  userId: number,
  params: PaginationParams
): Promise<PageResult<MessageDTO>> {
  const take = params.limit + 1;
  const messages = await prisma.message.findMany({
    where: { chatId },
    include: messageInclude,
    orderBy: { id: "desc" },
    cursor: params.cursor ? { id: params.cursor } : undefined,
    skip: params.cursor ? 1 : 0,
    take,
  });

  const hasMore = messages.length > params.limit;
  const page = hasMore ? messages.slice(0, params.limit) : messages;
  const nextCursor = hasMore ? page[page.length - 1]?.id : undefined;

  const items = page
    .slice()
    .reverse()
    .map((msg) => ({
      id: msg.id,
      chatId: msg.chatId,
      userId: msg.userId,
      messageText: msg.messageText,
      toxicityScore: msg.toxicityScore ?? null,
      toxicityCategory: msg.toxicityCategory ?? null,
      emotion: msg.emotion ?? null,
      isFlagged: msg.isFlagged,
      createdAt: msg.createdAt.toISOString(),
      user: serializeUser(msg.user),
      readReceipts: msg.readReceipts.map((receipt) => ({
        userId: receipt.userId,
        readAt: receipt.readAt.toISOString(),
      })),
    }));

  return { items, nextCursor };
}

export async function markMessagesRead(
  userId: number,
  chatId: number,
  messageIds: number[]
): Promise<MessageReadReceipt[]> {
  const uniqueIds = Array.from(new Set(messageIds))
    .filter((id) => Number.isFinite(id))
    .sort((a, b) => b - a)
    .slice(0, 50);

  if (uniqueIds.length === 0) {
    return [];
  }

  const unreadMessages = await prisma.message.findMany({
    where: {
      chatId,
      id: { in: uniqueIds },
      userId: { not: userId },
      readReceipts: {
        none: {
          userId,
        },
      },
    },
    select: { id: true },
    orderBy: { id: "desc" },
    take: 50,
  });

  if (unreadMessages.length === 0) {
    return [];
  }

  const readAt = new Date();
  const receiptData = unreadMessages.map((msg) => ({
    messageId: msg.id,
    userId,
    readAt,
  }));

  await prisma.messageReadReceipt.createMany({
    data: receiptData,
    skipDuplicates: true,
  });

  return prisma.messageReadReceipt.findMany({
    where: {
      userId,
      messageId: { in: unreadMessages.map((msg) => msg.id) },
    },
  });
}
