import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createRealtimeNotification } from "@/lib/notifications";
import { FriendRequestStatus } from "@prisma/client";
import { requireUser } from "@/lib/auth/guards";
import { getInactiveUserError } from "@/lib/auth/user-status";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

const userSelect = {
  id: true,
  username: true,
  profilePic: true,
  isPrivate: true,
  isOnline: true,
  lastSeen: true,
};

type FriendUserPayload = Record<string, unknown> & {
  lastSeen: Date | null;
};

type SerializedFriendUser = Record<string, unknown> & {
  lastSeen: string | null;
};

const serializeFriendUser = (
  user?: FriendUserPayload | null
): SerializedFriendUser | undefined =>
  user
    ? ({
        ...user,
        lastSeen: user.lastSeen ? user.lastSeen.toISOString() : null,
      } as SerializedFriendUser)
    : undefined;

export async function GET() {
  const requestId = createRequestId();
  const route = "GET /api/friends";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);
  const respond = <T,>(body: T, init?: ResponseInit) => withId(NextResponse.json(body, init));

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return respond({ error: "Unauthorized" }, { status: 401 });
      }

      const friendships = await prisma.friendship.findMany({
        where: {
          OR: [{ userAId: user.id }, { userBId: user.id }],
        },
        include: {
          userA: { select: userSelect },
          userB: { select: userSelect },
        },
        orderBy: { createdAt: "desc" },
      });

      const friends = friendships.map((friendship) => {
        const isUserA = friendship.userAId === user.id;
        const otherUser = isUserA ? friendship.userB : friendship.userA;
        return {
          id: otherUser.id,
          username: otherUser.username,
          profilePic: otherUser.profilePic,
          isPrivate: otherUser.isPrivate,
          isOnline: otherUser.isOnline,
          lastSeen: otherUser.lastSeen ? otherUser.lastSeen.toISOString() : null,
          friendSince: friendship.createdAt.toISOString(),
          friendshipId: friendship.id,
        };
      });

      const incomingRequests = await prisma.friendRequest.findMany({
        where: {
          receiverId: user.id,
          status: FriendRequestStatus.PENDING,
        },
        include: {
          requester: { select: userSelect },
        },
        orderBy: { createdAt: "asc" },
      });

      const outgoingRequests = await prisma.friendRequest.findMany({
        where: {
          requesterId: user.id,
          status: FriendRequestStatus.PENDING,
        },
        include: {
          receiver: { select: userSelect },
        },
        orderBy: { createdAt: "asc" },
      });

      return respond({
        friends,
        requests: {
          incoming: incomingRequests.map((req) => ({
            id: req.id,
            status: req.status,
            createdAt: req.createdAt.toISOString(),
            requester: serializeFriendUser(req.requester),
          })),
          outgoing: outgoingRequests.map((req) => ({
            id: req.id,
            status: req.status,
            createdAt: req.createdAt.toISOString(),
            receiver: serializeFriendUser(req.receiver),
          })),
        },
      });
    } catch (error) {
      logError(error, { requestId, route });
      return respond({ error: "Failed to fetch friends data" }, { status: 500 });
    }
  });
}

export async function POST(request: NextRequest) {
  const requestId = createRequestId();
  const route = "POST /api/friends";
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

      const body = await request.json().catch(() => null);
      const targetUserId = Number(body?.targetUserId);

      if (!targetUserId || Number.isNaN(targetUserId)) {
        return respond({ error: "A valid target user is required" }, { status: 400 });
      }

      if (targetUserId === user.id) {
        return respond(
          { error: "You cannot send a friend request to yourself" },
          { status: 400 }
        );
      }

      const targetUser = await prisma.user.findUnique({
        where: { id: targetUserId },
        select: userSelect,
      });

      if (!targetUser) {
        return respond({ error: "User not found" }, { status: 404 });
      }

      const existingFriendship = await prisma.friendship.findFirst({
        where: {
          OR: [
            { userAId: user.id, userBId: targetUserId },
            { userAId: targetUserId, userBId: user.id },
          ],
        },
      });

      if (existingFriendship) {
        return respond({ error: "You are already friends" }, { status: 400 });
      }

      const existingRequest = await prisma.friendRequest.findFirst({
        where: {
          OR: [
            { requesterId: user.id, receiverId: targetUserId },
            { requesterId: targetUserId, receiverId: user.id },
          ],
        },
      });

      if (existingRequest) {
        if (existingRequest.status === FriendRequestStatus.PENDING) {
          if (existingRequest.requesterId === user.id) {
            return respond({ error: "Friend request already sent" }, { status: 400 });
          }

          return respond(
            { error: "You already have a pending request from this user" },
            { status: 400 }
          );
        }

        const updatedRequest = await prisma.friendRequest.update({
          where: { id: existingRequest.id },
          data: {
            requesterId: user.id,
            receiverId: targetUserId,
            status: FriendRequestStatus.PENDING,
            createdAt: new Date(),
          },
          include: {
            requester: { select: userSelect },
            receiver: { select: userSelect },
          },
        });

        await createRealtimeNotification({
          userId: targetUserId,
          type: "FRIEND_REQUEST",
          title: "New friend request",
          content: `${user.username} sent you a friend request`,
        });

        return respond({ request: updatedRequest }, { status: 201 });
      }

      const friendRequest = await prisma.friendRequest.create({
        data: {
          requesterId: user.id,
          receiverId: targetUserId,
        },
        include: {
          requester: { select: userSelect },
          receiver: { select: userSelect },
        },
      });

      await createRealtimeNotification({
        userId: targetUserId,
        type: "FRIEND_REQUEST",
        title: "New friend request",
        content: `${user.username} sent you a friend request`,
      });

      return respond({ request: friendRequest }, { status: 201 });
    } catch (error) {
      logError(error, { requestId, route });
      return respond({ error: "Failed to send friend request" }, { status: 500 });
    }
  });
}

export async function PATCH(request: NextRequest) {
  const requestId = createRequestId();
  const route = "PATCH /api/friends";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);
  const respond = <T,>(body: T, init?: ResponseInit) => withId(NextResponse.json(body, init));

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return respond({ error: "Unauthorized" }, { status: 401 });
      }

      const body = await request.json().catch(() => null);
      const requestIdValue = Number(body?.requestId);
      const action = String(body?.action || "").toUpperCase();

      if (!requestIdValue || Number.isNaN(requestIdValue)) {
        return respond({ error: "requestId is required" }, { status: 400 });
      }

      if (!["ACCEPT", "REJECT"].includes(action)) {
        return respond(
          { error: "Action must be ACCEPT or REJECT" },
          { status: 400 }
        );
      }

      const friendRequest = await prisma.friendRequest.findUnique({
        where: { id: requestIdValue },
        include: {
          requester: { select: userSelect },
          receiver: { select: userSelect },
        },
      });

      if (!friendRequest || friendRequest.receiverId !== user.id) {
        return respond({ error: "Friend request not found" }, { status: 404 });
      }

      if (friendRequest.status !== FriendRequestStatus.PENDING) {
        return respond(
          { error: "This request has already been processed" },
          { status: 400 }
        );
      }

      if (action === "ACCEPT") {
        await prisma.friendRequest.update({
          where: { id: friendRequest.id },
          data: { status: FriendRequestStatus.ACCEPTED },
        });

        const [userAId, userBId] =
          friendRequest.requesterId < friendRequest.receiverId
            ? [friendRequest.requesterId, friendRequest.receiverId]
            : [friendRequest.receiverId, friendRequest.requesterId];

        await prisma.friendship.upsert({
          where: {
            userAId_userBId: { userAId, userBId },
          },
          update: {},
          create: {
            userAId,
            userBId,
          },
        });

        await createRealtimeNotification({
          userId: friendRequest.requesterId,
          type: "FRIEND_ACTIVITY",
          title: "Friend request accepted",
          content: `${user.username} accepted your friend request`,
        });

        return respond({
          status: "accepted",
          friend: {
            id: friendRequest.requester.id,
            username: friendRequest.requester.username,
            profilePic: friendRequest.requester.profilePic,
            isPrivate: friendRequest.requester.isPrivate,
          },
        });
      }

      await prisma.friendRequest.update({
        where: { id: friendRequest.id },
        data: { status: FriendRequestStatus.REJECTED },
      });

      await createRealtimeNotification({
        userId: friendRequest.requesterId,
        type: "FRIEND_ACTIVITY",
        title: "Friend request declined",
        content: `${user.username} declined your friend request`,
      });

      return respond({ status: "rejected" });
    } catch (error) {
      logError(error, { requestId, route });
      return respond({ error: "Failed to update friend request" }, { status: 500 });
    }
  });
}

export async function DELETE(request: NextRequest) {
  const requestId = createRequestId();
  const route = "DELETE /api/friends";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);
  const respond = <T,>(body: T, init?: ResponseInit) => withId(NextResponse.json(body, init));

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return respond({ error: "Unauthorized" }, { status: 401 });
      }

      const body = await request.json().catch(() => null);
      const friendUserId = Number(body?.userId);

      if (!friendUserId || Number.isNaN(friendUserId)) {
        return respond({ error: "userId is required" }, { status: 400 });
      }

      const friendship = await prisma.friendship.findFirst({
        where: {
          OR: [
            { userAId: user.id, userBId: friendUserId },
            { userAId: friendUserId, userBId: user.id },
          ],
        },
      });

      if (!friendship) {
        return respond({ error: "Friendship not found" }, { status: 404 });
      }

      await prisma.friendship.delete({ where: { id: friendship.id } });

      await createRealtimeNotification({
        userId: friendUserId,
        type: "FRIEND_ACTIVITY",
        title: "Friend removed",
        content: `${user.username} removed you from their friends list`,
      });

      return respond({ success: true });
    } catch (error) {
      logError(error, { requestId, route });
      return respond({ error: "Failed to remove friend" }, { status: 500 });
    }
  });
}
