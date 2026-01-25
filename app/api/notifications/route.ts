import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { parsePaginationParams } from "@/lib/pagination";
import { listNotificationsPage } from "@/lib/notifications";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

// GET all notifications for the current user
export async function GET(request: Request) {
  const requestId = createRequestId();
  const route = "GET /api/notifications";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return withId(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }

      const url = new URL(request.url);
      const params = parsePaginationParams(url.searchParams, 50);
      const unreadOnly = url.searchParams.get("unreadOnly") === "true";

      const page = await listNotificationsPage(user.id, params, unreadOnly);

      return withId(
        NextResponse.json({
          notifications: page.items,
          nextCursor: page.nextCursor,
        })
      );
    } catch (error) {
      logError(error, { requestId, route });
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      return withId(
        NextResponse.json(
          { error: "Failed to fetch notifications", details: errorMessage },
          { status: 500 }
        )
      );
    }
  });
}

// POST mark all notifications as read
export async function POST(request: Request) {
  const requestId = createRequestId();
  const route = "POST /api/notifications";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return withId(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }

      // Mark all unread notifications as read
      await prisma.notification.updateMany({
        where: {
          userId: user.id,
          isRead: false,
        },
        data: {
          isRead: true,
        },
      });

      return withId(NextResponse.json({ success: true }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json(
          { error: "Failed to mark notifications as read" },
          { status: 500 }
        )
      );
    }
  });
}

