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
  const route = "POST /api/moderation/warn";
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
      const reason =
        typeof body?.reason === "string" && body.reason.trim().length > 0
          ? body.reason.trim()
          : "Moderator warning issued from dashboard";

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
          action: "WARN",
          category: message.toxicityCategory || message.flaggedMessage?.toxicityCategory,
          decision: "warning",
          confidence: message.toxicityScore || message.flaggedMessage?.confidence,
          reason,
        },
      });

      await notifyUserModeration(targetUserId, reason, messageId, message.chatId);

      return withId(NextResponse.json({ ok: true }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to warn user" }, { status: 500 })
      );
    }
  });
}
