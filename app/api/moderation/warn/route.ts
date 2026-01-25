import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireModeratorUser } from "@/lib/moderator-auth";
import { notifyUserModeration } from "@/lib/moderation";

export async function POST(request: Request) {
  const moderator = await requireModeratorUser();
  if (!moderator) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const messageId = Number(body?.messageId);
  const providedUserId = Number(body?.userId);
  const reason =
    typeof body?.reason === "string" && body.reason.trim().length > 0
      ? body.reason.trim()
      : "Moderator warning issued from dashboard";

  if (!messageId || Number.isNaN(messageId)) {
    return NextResponse.json({ error: "messageId is required" }, { status: 400 });
  }

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { flaggedMessage: true },
  });

  if (!message) {
    return NextResponse.json({ error: "Message not found" }, { status: 404 });
  }

  const targetUserId = message.userId || providedUserId;
  if (!targetUserId) {
    return NextResponse.json({ error: "userId is required" }, { status: 400 });
  }

  await prisma.flaggedMessage.updateMany({
    where: { messageId },
    data: { flaggedById: moderator.id },
  });

  await prisma.moderationLog.create({
    data: {
      moderatorId: moderator.id,
      messageId,
      action: "WARN",
      category: message.toxicityCategory || message.flaggedMessage?.toxicityCategory,
      decision: "warning",
      confidence: message.toxicityScore || message.flaggedMessage?.confidence,
      reason,
    },
  });

  await notifyUserModeration(targetUserId, reason, messageId, message.chatId);

  return NextResponse.json({ ok: true });
}
