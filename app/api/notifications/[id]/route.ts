import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

export function parseNotificationId(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

// PATCH mark a specific notification as read
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  const requestId = createRequestId();
  const route = "PATCH /api/notifications/[id]";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return withId(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }

      const resolvedParams = await Promise.resolve(params);
      const notificationId = parseNotificationId(resolvedParams.id);
      if (!notificationId) {
        return withId(
          NextResponse.json({ error: "Invalid notification id" }, { status: 400 })
        );
      }

      // Verify notification belongs to user and update
      const notification = await prisma.notification.updateMany({
        where: {
          id: notificationId,
          userId: user.id,
        },
        data: {
          isRead: true,
        },
      });

      if (notification.count === 0) {
        return withId(
          NextResponse.json({ error: "Notification not found" }, { status: 404 })
        );
      }

      return withId(NextResponse.json({ success: true }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json(
          { error: "Failed to mark notification as read" },
          { status: 500 }
        )
      );
    }
  });
}

// DELETE a specific notification
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  const requestId = createRequestId();
  const route = "DELETE /api/notifications/[id]";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return withId(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }

      const resolvedParams = await Promise.resolve(params);
      const notificationId = parseNotificationId(resolvedParams.id);
      if (!notificationId) {
        return withId(
          NextResponse.json({ error: "Invalid notification id" }, { status: 400 })
        );
      }

      // Verify notification belongs to user and delete
      const notification = await prisma.notification.deleteMany({
        where: {
          id: notificationId,
          userId: user.id,
        },
      });

      if (notification.count === 0) {
        return withId(
          NextResponse.json({ error: "Notification not found" }, { status: 404 })
        );
      }

      return withId(NextResponse.json({ success: true }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json(
          { error: "Failed to delete notification" },
          { status: 500 }
        )
      );
    }
  });
}

