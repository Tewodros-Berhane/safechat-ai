import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

export async function POST() {
  const requestId = createRequestId();
  const route = "POST /api/auth/logout";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const cookieStore = await cookies();
    
    // Get all possible NextAuth cookie names
    const cookieNames = [
      "next-auth.session-token",
      "__Secure-next-auth.session-token",
      "next-auth.csrf-token",
      "__Host-next-auth.csrf-token",
    ];

    // Create response
    const response = NextResponse.json(
      { success: true, message: "Logged out successfully" },
      { status: 200 }
    );

    // Delete all NextAuth cookies from cookie store
    cookieNames.forEach((cookieName) => {
      cookieStore.delete(cookieName);
    });

    // Also set cookies in response headers to ensure they're deleted on client
    cookieNames.forEach((cookieName) => {
      response.cookies.set(cookieName, "", {
        expires: new Date(0),
        path: "/",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
      });
    });

      return withId(response);
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to logout" }, { status: 500 })
      );
    }
  });
}

