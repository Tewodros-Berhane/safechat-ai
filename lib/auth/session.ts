import { cookies } from "next/headers";
import { getServerSession } from "next-auth/next";
import { decode } from "next-auth/jwt";
import type { Session } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { prisma } from "@/lib/prisma";
import type { User } from "@prisma/client";

export async function getSessionFromCookies(): Promise<Session | null> {
  try {
    const cookieStore = await cookies();
    const sessionToken =
      cookieStore.get(
        process.env.NODE_ENV === "production"
          ? "__Secure-next-auth.session-token"
          : "next-auth.session-token"
      )?.value || null;

    if (!sessionToken) {
      return null;
    }

    const decoded = await decode({
      token: sessionToken,
      secret: process.env.NEXTAUTH_SECRET || "",
    });

    if (!decoded || !decoded.email) {
      return null;
    }

    const exp = typeof decoded.exp === "number" ? decoded.exp : undefined;
    const numericId =
      typeof decoded.id === "number"
        ? decoded.id
        : typeof decoded.sub === "string"
          ? Number(decoded.sub)
          : 0;
    const userId = Number.isNaN(numericId) ? 0 : numericId;
    const role = typeof decoded.role === "string" ? decoded.role : "USER";

    return {
      user: { email: decoded.email, id: userId, role },
      expires: exp ? new Date(exp * 1000).toISOString() : new Date().toISOString(),
    };
  } catch (error) {
    console.error("Error decoding session:", error);
    return null;
  }
}

export async function getNextAuthSession(): Promise<Session | null> {
  return (await getServerSession(authOptions)) as Session | null;
}

export async function getCurrentUser(): Promise<User | null> {
  const session = (await getNextAuthSession()) ?? (await getSessionFromCookies());
  if (!session?.user?.email) {
    return null;
  }

  return prisma.user.findUnique({
    where: { email: session.user.email },
  });
}
