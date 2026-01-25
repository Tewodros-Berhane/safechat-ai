import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import crypto from "crypto";
import { sendPasswordResetEmail } from "@/lib/mailer";
import { z } from "zod";
import { getClientIp, rateLimit } from "@/lib/rate-limit";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

export async function POST(req: Request) {
  const requestId = createRequestId();
  const route = "POST /api/auth/forgot-password";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const body = await req.json().catch(() => null);
      const emailSchema = z.object({
        email: z.string().trim().email().transform((value) => value.toLowerCase()),
      });

      let email: string;
      try {
        ({ email } = emailSchema.parse(body));
      } catch (error) {
        return withId(
          NextResponse.json({ error: "Email is required" }, { status: 400 })
        );
      }

      const ip = getClientIp(req.headers);
      const limit = await rateLimit({
        key: `forgot:${ip}:${email}`,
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
            { message: "If an account exists, a reset email has been sent." },
            { status: 429, headers: { "Retry-After": retryAfter.toString() } }
          )
        );
      }

      const user = await prisma.user.findUnique({ where: { email } });
      if (!user) {
        return withId(
          NextResponse.json({
            message: "If an account exists, a reset email has been sent.",
          })
        );
      }

      const token = crypto.randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + 1000 * 60 * 15); // 15 min

      await prisma.passwordResetToken.create({
        data: { token, userId: user.id, expiresAt },
      });

      const resetLink = `${process.env.NEXT_PUBLIC_BASE_URL}/auth/reset-password?token=${token}`;

      try {
        await sendPasswordResetEmail(email, resetLink);
      } catch (err) {
        logError(err, { requestId, route, userId: user.id });
      }

      return withId(
        NextResponse.json({
          message: "If an account exists, a reset email has been sent.",
        })
      );
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to process request" }, { status: 500 })
      );
    }
  });
}
