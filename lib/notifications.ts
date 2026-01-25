import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { emitToUser } from "@/lib/socket";
import type { PaginationParams, PageResult } from "@/lib/pagination";

const userSelection = {
  select: {
    id: true,
    username: true,
    profilePic: true,
    isPrivate: true,
    isOnline: true,
    lastSeen: true,
  },
};

export const notificationInclude = {
  chat: {
    include: {
      user1: userSelection,
      user2: userSelection,
    },
  },
  message: {
    include: {
      user: userSelection,
    },
  },
} satisfies Prisma.NotificationInclude;

export type NotificationWithRelations = Prisma.NotificationGetPayload<{
  include: typeof notificationInclude;
}>;

export async function createRealtimeNotification(
  data: Prisma.NotificationCreateArgs["data"]
) {
  const notification = await prisma.notification.create({
    data,
    include: notificationInclude,
  });
  const payload = JSON.parse(JSON.stringify(notification));
  emitToUser(notification.userId, "notification:new", { notification: payload });
  return notification;
}

export async function listNotificationsPage(
  userId: number,
  params: PaginationParams,
  unreadOnly: boolean
): Promise<PageResult<NotificationWithRelations>> {
  const take = params.limit + 1;
  const notifications = await prisma.notification.findMany({
    where: {
      userId,
      ...(unreadOnly ? { isRead: false } : {}),
    },
    include: notificationInclude,
    orderBy: { id: "desc" },
    cursor: params.cursor ? { id: params.cursor } : undefined,
    skip: params.cursor ? 1 : 0,
    take,
  });

  const hasMore = notifications.length > params.limit;
  const page = hasMore ? notifications.slice(0, params.limit) : notifications;
  const nextCursor = hasMore ? page[page.length - 1]?.id : undefined;

  return { items: page, nextCursor };
}
