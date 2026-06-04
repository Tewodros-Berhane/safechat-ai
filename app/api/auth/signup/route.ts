import { NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { prisma } from "@/lib/prisma";
import { parseSignupInput } from "@/lib/validation/auth";
import { getClientIp, rateLimit } from "@/lib/rate-limit";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

const publicUserSelect = {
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
};

export async function POST(req: Request) {
  const requestId = createRequestId();
  const route = "POST /api/auth/signup";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const body = await req.json().catch(() => null);
      let input: ReturnType<typeof parseSignupInput>;
      try {
        input = parseSignupInput(body);
      } catch {
        return withId(
          NextResponse.json({ error: "Invalid signup input" }, { status: 400 })
        );
      }

      const ip = getClientIp(req.headers);
      const limit = await rateLimit({
        key: `signup:${ip}:${input.email}`,
        limit: 5,
        windowSeconds: 60,
      });

      if (!limit.ok) {
        const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
        return withId(
          NextResponse.json(
            { error: "Too many signup attempts. Please try again later." },
            { status: 429, headers: { "Retry-After": retryAfter.toString() } }
          )
        );
      }

      const existingUser = await prisma.user.findUnique({
        where: { email: input.email },
      });
      if (existingUser) {
        return withId(
          NextResponse.json({ error: "User already exists" }, { status: 400 })
        );
      }

      const existingUsername = await prisma.user.findUnique({
        where: { username: input.username },
      });
      if (existingUsername) {
        return withId(
          NextResponse.json({ error: "Username already exists" }, { status: 400 })
        );
      }

      const hashedPassword = await bcrypt.hash(input.password, 10);

      const newUser = await prisma.user.create({
        data: {
          username: input.username,
          email: input.email,
          passwordHash: hashedPassword,
          isPrivate: false,
        },
        select: publicUserSelect,
      });

      return withId(NextResponse.json({ success: true, user: newUser }));
    } catch (err) {
      logError(err, { requestId, route });
      return withId(
        NextResponse.json({ error: "Something went wrong" }, { status: 500 })
      );
    }
  });
}
