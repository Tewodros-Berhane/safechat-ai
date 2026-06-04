import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireModeratorUser } from "@/lib/moderator-auth";
import { notifyUserModeration } from "@/lib/moderation";
import { parsePositiveIntegerId } from "@/lib/validation/ids";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

export async function POST(request: Request) {
  const requestId = createRequestId();
  const route = "POST /api/moderation/delete";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const moderator = await requireModeratorUser();
      if (!moderator) {
        return withId(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
      }

      const body = await request.json().catch(() => null);
      const messageId = parsePositiveIntegerId(body?.messageId);
      if (!messageId) {
        return withId(
          NextResponse.json({ error: "messageId is required" }, { status: 400 })
        );
      }

      const message = await prisma.message.findUnique({
        where: { id: messageId },
        include: { flaggedMessage: true },
      });

      if (!message) {
        return withId(NextResponse.json({ error: "Message not found" }, { status: 404 }));
      }

      await prisma.message.update({
        where: { id: messageId },
        data: {
          messageText: "[removed by moderation]",
          isFlagged: true,
          toxicityScore: message.toxicityScore || message.flaggedMessage?.confidence,
          toxicityCategory: message.toxicityCategory || message.flaggedMessage?.toxicityCategory,
        },
      });

      await prisma.flaggedMessage.updateMany({
        where: { messageId },
        data: { flaggedById: moderator.id },
      });

      await prisma.moderationLog.create({
        data: {
          moderatorId: moderator.id,
          messageId,
          action: "DELETE",
          category: message.toxicityCategory || message.flaggedMessage?.toxicityCategory,
          decision: "removed",
          confidence: message.toxicityScore || message.flaggedMessage?.confidence,
          reason: "Message removed by moderator",
        },
      });

      await notifyUserModeration(
        message.userId,
        "Your message was removed by moderation. Please review our community guidelines.",
        messageId,
        message.chatId
      );

      return withId(NextResponse.json({ ok: true }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to delete message" }, { status: 500 })
      );
    }
  });
}
