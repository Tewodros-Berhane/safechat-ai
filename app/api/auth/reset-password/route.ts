// app/api/auth/reset-password/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcrypt";
import { parseResetInput } from "@/lib/validation/auth";
import { getClientIp, rateLimit } from "@/lib/rate-limit";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

export async function POST(req: Request) {
  const requestId = createRequestId();
  const route = "POST /api/auth/reset-password";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const body = await req.json().catch(() => null);
      let input: ReturnType<typeof parseResetInput>;
      try {
        input = parseResetInput(body);
      } catch {
        return withId(
          NextResponse.json({ error: "Invalid reset request" }, { status: 400 })
        );
      }

      const ip = getClientIp(req.headers);
      const limit = await rateLimit({
        key: `reset:${ip}`,
        limit: 5,
        windowSeconds: 60,
      });

      if (!limit.ok) {
        const retryAfter = Math.max(
          1,
          Math.ceil((limit.resetAt - Date.now()) / 1000)
        );
        return withId(
          NextResponse.json(
            { error: "Too many reset attempts. Please try again later." },
            { status: 429, headers: { "Retry-After": retryAfter.toString() } }
          )
        );
      }

      const resetToken = await prisma.passwordResetToken.findUnique({
        where: { token: input.token },
      });
      if (!resetToken || resetToken.expiresAt < new Date()) {
        return withId(
          NextResponse.json({ error: "Invalid or expired token" }, { status: 400 })
        );
      }

      const hashedPassword = await bcrypt.hash(input.password, 10);

      await prisma.user.update({
        where: { id: resetToken.userId },
        data: { passwordHash: hashedPassword },
      });

      await prisma.passwordResetToken.deleteMany({
        where: { userId: resetToken.userId },
      });

      return withId(
        NextResponse.json({ message: "Password updated successfully" })
      );
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to reset password" }, { status: 500 })
      );
    }
  });
}
