import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FriendRequestStatus } from "@prisma/client";
import { requireUser } from "@/lib/auth/guards";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

const userSelect = {
  id: true,
  username: true,
  email: true,
  profilePic: true,
  isPrivate: true,
  isOnline: true,
  lastSeen: true,
};

export async function GET(request: NextRequest) {
  const requestId = createRequestId();
  const route = "GET /api/user/search";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return withId(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }

      const searchParams = request.nextUrl.searchParams;
      const query = (searchParams.get("q") || "").trim();

      if (!query) {
        return withId(NextResponse.json({ users: [] }));
      }

      const [friendships, pendingRequests, users] = await Promise.all([
        prisma.friendship.findMany({
          where: {
            OR: [{ userAId: user.id }, { userBId: user.id }],
          },
        }),
        prisma.friendRequest.findMany({
          where: {
            status: FriendRequestStatus.PENDING,
            OR: [{ requesterId: user.id }, { receiverId: user.id }],
          },
        }),
        prisma.user.findMany({
          where: {
            AND: [
              {
                OR: [
                  { username: { contains: query, mode: "insensitive" } },
                  { email: { contains: query, mode: "insensitive" } },
                ],
              },
              { id: { not: user.id } },
            ],
          },
          select: userSelect,
          take: 10,
        }),
      ]);

      const friendIds = new Set<number>();
      friendships.forEach((friendship) => {
        friendIds.add(
          friendship.userAId === user.id ? friendship.userBId : friendship.userAId
        );
      });

      const outgoingRequests = new Set<number>();
      const incomingRequests = new Set<number>();
      pendingRequests.forEach((req) => {
        if (req.requesterId === user.id) {
          outgoingRequests.add(req.receiverId);
        } else {
          incomingRequests.add(req.requesterId);
        }
      });

      const enrichedUsers = users.map((candidate) => {
        let relationship: "FRIEND" | "OUTGOING_REQUEST" | "INCOMING_REQUEST" | "NONE" =
          "NONE";
        if (friendIds.has(candidate.id)) {
          relationship = "FRIEND";
        } else if (incomingRequests.has(candidate.id)) {
          relationship = "INCOMING_REQUEST";
        } else if (outgoingRequests.has(candidate.id)) {
          relationship = "OUTGOING_REQUEST";
        }

        return {
          ...candidate,
          relationship,
        };
      });

      return withId(NextResponse.json({ users: enrichedUsers }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to search users" }, { status: 500 })
      );
    }
  });
}
