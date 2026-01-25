import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { emitToUser } from "@/lib/socket";
import { requireUser } from "@/lib/auth/guards";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const user = await requireUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const resolvedParams = await Promise.resolve(params);
    const chatId = parseInt(resolvedParams.id);

    const chat = await prisma.chat.findFirst({
      where: {
        id: chatId,
        OR: [{ user1Id: user.id }, { user2Id: user.id }],
      },
    });

    if (!chat) {
      return NextResponse.json(
        { error: "Chat not found or access denied" },
        { status: 404 }
      );
    }

    const body = await request.json().catch(() => null);
    const messageIds: number[] | undefined = Array.isArray(body?.messageIds)
      ? body.messageIds
          .map((id: unknown) => Number(id))
          .filter((id): id is number => !Number.isNaN(id))
      : undefined;

    const messages = await prisma.message.findMany({
      where: {
        chatId,
        userId: { not: user.id },
        ...(messageIds?.length ? { id: { in: messageIds } } : {}),
      },
      select: {
        id: true,
        readReceipts: {
          select: {
            userId: true,
          },
        },
      },
    });

    const unreadMessageIds = messages
      .filter((msg) => !msg.readReceipts.some((receipt) => receipt.userId === user.id))
      .map((msg) => msg.id);

    if (unreadMessageIds.length === 0) {
      return NextResponse.json({ receipts: [] });
    }

    const receiptData = unreadMessageIds.map((messageId) => ({
      messageId,
      userId: user.id,
      readAt: new Date(),
    }));

    await prisma.messageReadReceipt.createMany({
      data: receiptData,
      skipDuplicates: true,
    });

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

    return NextResponse.json({
      receipts: receiptData.map((receipt) => ({
        messageId: receipt.messageId,
        userId: receipt.userId,
        readAt: receipt.readAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("Error marking messages as read:", error);
    return NextResponse.json(
      { error: "Failed to mark messages as read" },
      { status: 500 }
    );
  }
}
