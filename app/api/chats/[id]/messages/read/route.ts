import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { emitToUser } from "@/lib/socket";
import { requireUser } from "@/lib/auth/guards";
import { markMessagesRead } from "@/lib/messages";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  const requestId = createRequestId();
  const route = "POST /api/chats/[id]/messages/read";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return withId(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }

      const resolvedParams = await Promise.resolve(params);
      const chatId = Number(resolvedParams.id);
      if (!Number.isFinite(chatId)) {
        return withId(NextResponse.json({ error: "Invalid chat id" }, { status: 400 }));
      }

      const chat = await prisma.chat.findFirst({
        where: {
          id: chatId,
          OR: [{ user1Id: user.id }, { user2Id: user.id }],
        },
      });

      if (!chat) {
        return withId(
          NextResponse.json(
            { error: "Chat not found or access denied" },
            { status: 404 }
          )
        );
      }

      const body = await request.json().catch(() => null);
      const rawMessageIds: unknown[] = Array.isArray(body?.messageIds)
        ? body.messageIds
        : [];
      const messageIds =
        rawMessageIds.length > 0
          ? rawMessageIds
              .map((id) => Number(id))
              .filter((id: number): id is number => Number.isFinite(id))
          : undefined;

      let targetIds = messageIds;
      if (!targetIds || targetIds.length === 0) {
        const recentUnread = await prisma.message.findMany({
          where: {
            chatId,
            userId: { not: user.id },
            readReceipts: {
              none: {
                userId: user.id,
              },
            },
          },
          select: { id: true },
          orderBy: { id: "desc" },
          take: 50,
        });
        targetIds = recentUnread.map((msg) => msg.id);
      }

      const receiptData = await markMessagesRead(user.id, chatId, targetIds ?? []);

      if (receiptData.length === 0) {
        return withId(NextResponse.json({ receipts: [] }));
      }

      const otherUserId = chat.user1Id === user.id ? chat.user2Id : chat.user1Id;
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

      return withId(
        NextResponse.json({
          receipts: receiptData.map((receipt) => ({
            messageId: receipt.messageId,
            userId: receipt.userId,
            readAt: receipt.readAt.toISOString(),
          })),
        })
      );
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json(
          { error: "Failed to mark messages as read" },
          { status: 500 }
        )
      );
    }
  });
}
