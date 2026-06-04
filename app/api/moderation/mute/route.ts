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
  const route = "POST /api/moderation/mute";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const moderator = await requireModeratorUser();
      if (!moderator) {
        return withId(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
      }

      const body = await request.json().catch(() => null);
      const messageId = parsePositiveIntegerId(body?.messageId);
      const providedUserId = Number(body?.userId);
      const duration =
        typeof body?.duration === "string" && body.duration.trim().length > 0
          ? body.duration.trim()
          : "1h";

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

      const targetUserId = message.userId || providedUserId;
      if (!targetUserId) {
        return withId(NextResponse.json({ error: "userId is required" }, { status: 400 }));
      }

      await prisma.flaggedMessage.updateMany({
        where: { messageId },
        data: { flaggedById: moderator.id },
      });

      await prisma.moderationLog.create({
        data: {
          moderatorId: moderator.id,
          messageId,
          action: "MUTE",
          category: message.toxicityCategory || message.flaggedMessage?.toxicityCategory,
          decision: "muted",
          confidence: message.toxicityScore || message.flaggedMessage?.confidence,
          reason: `Muted for ${duration}`,
        },
      });

      await notifyUserModeration(
        targetUserId,
        `You have been muted for ${duration} due to a moderation decision.`,
        messageId,
        message.chatId
      );

      return withId(NextResponse.json({ ok: true }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to mute user" }, { status: 500 })
      );
    }
  });
}
