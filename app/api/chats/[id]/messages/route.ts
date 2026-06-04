import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { emitToUser } from "@/lib/socket";
import { requireUser } from "@/lib/auth/guards";
import { getInactiveUserError } from "@/lib/auth/user-status";
import { parsePaginationParams } from "@/lib/pagination";
import { listMessagesPage, markMessagesRead } from "@/lib/messages";
import { enqueueModerationJob } from "@/lib/queue/moderation";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

const participantSelect = {
  select: {
    id: true,
    username: true,
    profilePic: true,
    isPrivate: true,
    isOnline: true,
    lastSeen: true,
  },
};

type ParticipantPayload = Record<string, unknown> & {
  lastSeen: Date | null;
};

type SerializedParticipant = Record<string, unknown> & {
  lastSeen: string | null;
};

const serializeUser = (
  user?: ParticipantPayload | null
): SerializedParticipant | undefined =>
  user
    ? ({
      ...user,
      lastSeen: user.lastSeen ? user.lastSeen.toISOString() : null,
    } as SerializedParticipant)
    : undefined;

const messageInclude = {
  user: {
    select: {
      id: true,
      username: true,
      profilePic: true,
      isPrivate: true,
      isOnline: true,
      lastSeen: true,
    },
  },
  readReceipts: {
    select: {
      userId: true,
      readAt: true,
    },
  },
};

// GET all messages for a specific chat
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  const requestId = createRequestId();
  const route = "GET /api/chats/[id]/messages";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);
  const respond = <T,>(body: T, init?: ResponseInit) => withId(NextResponse.json(body, init));

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return respond({ error: "Unauthorized" }, { status: 401 });
      }

      const resolvedParams = await Promise.resolve(params);
      const chatId = Number(resolvedParams.id);
      if (!Number.isFinite(chatId)) {
        return respond({ error: "Invalid chat id" }, { status: 400 });
      }

      // Verify user has access to this chat
      const chat = await prisma.chat.findFirst({
        where: {
          id: chatId,
          OR: [{ user1Id: user.id }, { user2Id: user.id }],
        },
        include: {
          user1: participantSelect,
          user2: participantSelect,
        },
      });

      if (!chat) {
        return respond({ error: "Chat not found or access denied" }, { status: 404 });
      }

      const { limit, cursor } = parsePaginationParams(
        new URL(request.url).searchParams,
        50
      );

      const page = await listMessagesPage(chatId, user.id, { limit, cursor });

      const unreadMessageIds = page.items
        .filter(
          (msg) =>
            msg.userId !== user.id &&
            !msg.readReceipts.some((receipt) => receipt.userId === user.id)
        )
        .map((msg) => msg.id);

      const receiptData = await markMessagesRead(user.id, chatId, unreadMessageIds);

      if (receiptData.length > 0) {
        receiptData.forEach((receipt) => {
          const message = page.items.find((msg) => msg.id === receipt.messageId);
          if (message) {
            message.readReceipts.push({
              userId: receipt.userId,
              readAt: receipt.readAt.toISOString(),
            });
          }
        });

        const otherUserId =
          chat.user1Id === user.id ? chat.user2Id : chat.user1Id;
        if (otherUserId) {
          emitToUser(otherUserId, "message:read", {
            chatId,
            receipts: receiptData.map((receipt) => ({
              messageId: receipt.messageId,
              userId: receipt.userId,
              readAt: receipt.readAt.toISOString(),
            })),
          });
        }
      }

      return respond({
        messages: page.items,
        nextCursor: page.nextCursor,
      });
    } catch (error) {
      logError(error, { requestId, route });
      return respond({ error: "Failed to fetch messages" }, { status: 500 });
    }
  });
}

// POST send a new message
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  const requestId = createRequestId();
  const route = "POST /api/chats/[id]/messages";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);
  const respond = <T,>(body: T, init?: ResponseInit) => withId(NextResponse.json(body, init));

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return respond({ error: "Unauthorized" }, { status: 401 });
      }
      const inactiveError = getInactiveUserError(user);
      if (inactiveError) {
        return respond({ error: inactiveError }, { status: 403 });
      }

      const resolvedParams = await Promise.resolve(params);
      const chatId = Number(resolvedParams.id);
      if (!Number.isFinite(chatId)) {
        return respond({ error: "Invalid chat id" }, { status: 400 });
      }

      // Verify user has access to this chat
      const chat = await prisma.chat.findFirst({
        where: {
          id: chatId,
          OR: [{ user1Id: user.id }, { user2Id: user.id }],
        },
        include: {
          user1: participantSelect,
          user2: participantSelect,
        },
      });

      if (!chat) {
        return respond({ error: "Chat not found or access denied" }, { status: 404 });
      }

      const body = await request.json();
      const { messageText } = body;

      if (
        !messageText ||
        typeof messageText !== "string" ||
        messageText.trim().length === 0
      ) {
        return respond({ error: "Message text is required" }, { status: 400 });
      }

      // Create the message
      const message = await prisma.message.create({
        data: {
          chatId,
          userId: user.id,
          messageText: messageText.trim(),
        },
        include: messageInclude,
      });

      enqueueModerationJob({
        messageId: message.id,
        chatId,
        userId: user.id,
        messageText: message.messageText,
        createdAt: message.createdAt.toISOString(),
      }).catch((error) => {
        logError(error, { requestId, route, userId: user.id });
      });

      // Update chat's updatedAt timestamp
      await prisma.chat.update({
        where: { id: chatId },
        data: { updatedAt: new Date() },
      });

      // Transform message
      const transformedMessage = {
        id: message.id,
        chatId: message.chatId,
        userId: message.userId,
        messageText: message.messageText,
        toxicityScore: message.toxicityScore,
        toxicityCategory: message.toxicityCategory,
        emotion: message.emotion,
        isFlagged: message.isFlagged,
        createdAt: message.createdAt.toISOString(),
        user: serializeUser(message.user),
        readReceipts: message.readReceipts.map((receipt) => ({
          userId: receipt.userId,
          readAt: receipt.readAt.toISOString(),
        })),
      };

      if (chat) {
        const recipientId = chat.user1Id === user.id ? chat.user2Id : chat.user1Id;
        const chatPreview = {
          id: chat.id,
          user1Id: chat.user1Id,
          user2Id: chat.user2Id,
          type: chat.type,
          title: chat.title,
          createdAt: chat.createdAt.toISOString(),
          updatedAt: transformedMessage.createdAt,
          user1: serializeUser(chat.user1),
          user2: serializeUser(chat.user2),
          lastMessage: transformedMessage,
        };

        if (recipientId) {
          emitToUser(recipientId, "message:new", {
            chatId,
            message: transformedMessage,
            chatPreview,
          });
        }
      }

      return respond({ message: transformedMessage }, { status: 201 });
    } catch (error) {
      logError(error, { requestId, route });
      return respond({ error: "Failed to send message" }, { status: 500 });
    }
  });
}
