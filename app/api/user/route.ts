import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { parseProfileInput } from "@/lib/validation/auth";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

// GET current user
export async function GET() {
  const requestId = createRequestId();
  const route = "GET /api/user";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const sessionUser = await requireUser();
      if (!sessionUser) {
        return withId(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }

      const user = await prisma.user.findUnique({
        where: { id: sessionUser.id },
        select: {
          id: true,
          username: true,
          email: true,
          age: true,
          isPrivate: true,
          isOnline: true,
          lastSeen: true,
          role: true,
          profilePic: true,
          createdAt: true,
          updatedAt: true,
          _count: {
            select: {
              chats1: true,
              chats2: true,
            },
          },
        },
      });

      if (!user) {
        return withId(NextResponse.json({ error: "User not found" }, { status: 404 }));
      }

      // Return user without passwordHash
      const { _count, ...userData } = user;
      const chatCount =
        (_count.chats1 || 0) + (_count.chats2 || 0);

      return withId(
        NextResponse.json({
          user: {
            ...userData,
            chatCount,
          },
        })
      );
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to fetch user" }, { status: 500 })
      );
    }
  });
}

// PATCH update user
export async function PATCH(request: NextRequest) {
  const requestId = createRequestId();
  const route = "PATCH /api/user";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const sessionUser = await requireUser();
      if (!sessionUser) {
        return withId(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }

      const contentType = request.headers.get("content-type") || "";
      if (contentType.includes("multipart/form-data")) {
        return withId(
          NextResponse.json(
            { error: "Direct uploads are no longer supported. Use signed uploads." },
            { status: 400 }
          )
        );
      }

      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return withId(
          NextResponse.json({ error: "Invalid request body" }, { status: 400 })
        );
      }

      let username: string | undefined;
      let email: string | undefined;
      if (body.username !== undefined || body.email !== undefined) {
        try {
          const parsed = parseProfileInput(body);
          username = parsed.username;
          email = parsed.email;
        } catch {
          return withId(
            NextResponse.json({ error: "Invalid profile input" }, { status: 400 })
          );
        }
      }

      const age =
        typeof body.age === "number" && !Number.isNaN(body.age) ? body.age : undefined;
      const isPrivate = typeof body.isPrivate === "boolean" ? body.isPrivate : undefined;
      let profilePic: string | undefined;
      if (typeof body.profilePic === "string" && body.profilePic.trim()) {
        const trimmed = body.profilePic.trim();
        if (
          trimmed.startsWith("http://") ||
          trimmed.startsWith("https://") ||
          trimmed.startsWith("/")
        ) {
          profilePic = trimmed;
        }
      }

      // Update user
      if (
        username === undefined &&
        email === undefined &&
        age === undefined &&
        isPrivate === undefined &&
        profilePic === undefined
      ) {
        return withId(
          NextResponse.json({ error: "No profile updates provided" }, { status: 400 })
        );
      }

      if (username !== undefined || email !== undefined) {
        const existingIdentity = await prisma.user.findFirst({
          where: {
            id: { not: sessionUser.id },
            OR: [
              ...(username !== undefined ? [{ username }] : []),
              ...(email !== undefined ? [{ email }] : []),
            ],
          },
          select: { id: true, username: true, email: true },
        });

        if (existingIdentity?.username === username) {
          return withId(
            NextResponse.json({ error: "Username already exists" }, { status: 400 })
          );
        }

        if (existingIdentity?.email === email) {
          return withId(
            NextResponse.json({ error: "Email already exists" }, { status: 400 })
          );
        }
      }

      const updatedUser = await prisma.user.update({
        where: { id: sessionUser.id },
        data: {
          ...(username && { username }),
          ...(email && { email }),
          ...(age !== undefined && { age }),
          ...(profilePic !== undefined && { profilePic }),
          ...(isPrivate !== undefined && { isPrivate }),
        },
        select: {
          id: true,
          username: true,
          email: true,
          age: true,
          isPrivate: true,
          role: true,
          profilePic: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      return withId(NextResponse.json({ user: updatedUser }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to update user" }, { status: 500 })
      );
    }
  });
}

