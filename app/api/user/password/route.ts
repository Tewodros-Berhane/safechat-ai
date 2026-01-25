import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcrypt";
import { requireUser } from "@/lib/auth/guards";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

export async function POST(request: Request) {
  const requestId = createRequestId();
  const route = "POST /api/user/password";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return withId(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }

      const body = await request.json().catch(() => null);
      const currentPassword = body?.currentPassword as string | undefined;
      const newPassword = body?.newPassword as string | undefined;

      if (!currentPassword || !newPassword) {
        return withId(
          NextResponse.json(
            { error: "Current password and new password are required" },
            { status: 400 }
          )
        );
      }

      if (newPassword.length < 8) {
        return withId(
          NextResponse.json(
            { error: "New password must be at least 8 characters" },
            { status: 400 }
          )
        );
      }

      const matches = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!matches) {
        return withId(
          NextResponse.json(
            { error: "Current password is incorrect" },
            { status: 400 }
          )
        );
      }

      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: hashedPassword },
      });

      return withId(NextResponse.json({ success: true }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to change password" }, { status: 500 })
      );
    }
  });
}
