// app/api/auth/reset-password/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcrypt";
import { parseResetInput } from "@/lib/validation/auth";
import { getClientIp, rateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  let input: ReturnType<typeof parseResetInput>;
  try {
    input = parseResetInput(body);
  } catch (error) {
    return NextResponse.json({ error: "Invalid reset request" }, { status: 400 });
  }

  const ip = getClientIp(req.headers);
  const limit = await rateLimit({
    key: `reset:${ip}`,
    limit: 5,
    windowSeconds: 60,
  });

  if (!limit.ok) {
    const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { error: "Too many reset attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": retryAfter.toString() } }
    );
  }

  const resetToken = await prisma.passwordResetToken.findUnique({
    where: { token: input.token },
  });
  if (!resetToken || resetToken.expiresAt < new Date()) {
    return NextResponse.json({ error: "Invalid or expired token" }, { status: 400 });
  }

  const hashedPassword = await bcrypt.hash(input.password, 10);

  await prisma.user.update({
    where: { id: resetToken.userId },
    data: { passwordHash: hashedPassword },
  });

  await prisma.passwordResetToken.delete({ where: { token: input.token } });

  return NextResponse.json({ message: "Password updated successfully" });
}
