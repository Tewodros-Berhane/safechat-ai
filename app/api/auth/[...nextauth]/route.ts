import NextAuth from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import bcrypt from "bcrypt";
import type { NextAuthOptions } from "next-auth";
import { prisma } from "@/lib/prisma";
import { parseLoginInput } from "@/lib/validation/auth";
import { getClientIp, rateLimit } from "@/lib/rate-limit";
import { getInactiveUserError } from "@/lib/auth/user-status";
import { NextResponse } from "next/server";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        let input: ReturnType<typeof parseLoginInput>;
        try {
          input = parseLoginInput(credentials ?? {});
        } catch {
          throw new Error("Missing email or password");
        }

        const ip = getClientIp(req?.headers as Headers | Record<string, string> | undefined);
        const limit = await rateLimit({
          key: `login:${ip}:${input.email}`,
          limit: 10,
          windowSeconds: 60,
        });

        if (!limit.ok) {
          throw new Error("Too many login attempts. Please try again later.");
        }

        const user = await prisma.user.findUnique({
          where: { email: input.email },
        });

        if (!user) throw new Error("User not found");

        const inactiveError = getInactiveUserError(user);
        if (inactiveError) throw new Error(inactiveError);

        const isValid = await bcrypt.compare(input.password, user.passwordHash);
        if (!isValid) throw new Error("Invalid password");

        // Return user with id as string (NextAuth requirement) and exclude passwordHash
        return {
          id: String(user.id),
          email: user.email,
          name: user.username,
          image: user.profilePic || undefined,
        };
      },
    }),
  ],
  session: { strategy: "jwt" },
  pages: {
    signIn: "/auth/login",
  },
  callbacks: {
    async jwt({ token, user }) {
      // Add user id and role to the token on initial sign in
      if (user) {
        const dbUser = await prisma.user.findUnique({
          where: { id: Number(user.id) },
          select: { id: true, role: true },
        });
        if (dbUser) {
          token.id = dbUser.id;
          token.role = dbUser.role;
        }
      }
      return token;
    },
    async session({ session, token }) {
      // Add user id and role to the session
      if (token && session.user) {
        session.user.id = token.id as number;
        session.user.role = token.role as string;
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

const handler = NextAuth(authOptions) as (req: Request) => Promise<NextResponse>;

const wrapAuthHandler = async (method: string, request: Request) => {
  const requestId = createRequestId();
  const route = `${method} /api/auth`;
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const response = await handler(request);
      return withId(response);
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Authentication failed" }, { status: 500 })
      );
    }
  });
};

export async function GET(request: Request) {
  return wrapAuthHandler("GET", request);
}

export async function POST(request: Request) {
  return wrapAuthHandler("POST", request);
}
