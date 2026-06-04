import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guards";
import {
  createProfilePhotoUpload,
  ProfilePhotoValidationError,
} from "@/lib/storage/profile-photo";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

export async function POST(request: Request) {
  const requestId = createRequestId();
  const route = "POST /api/user/profile-photo";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const user = await requireUser();
      if (!user) {
        return withId(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
      }

      const body = await request.json().catch(() => null);
      const contentType =
        typeof body?.contentType === "string" ? body.contentType : "";
      const contentLength =
        typeof body?.contentLength === "number"
          ? body.contentLength
          : Number(body?.contentLength);

      if (!contentType || !Number.isFinite(contentLength)) {
        return withId(
          NextResponse.json(
            { error: "contentType and contentLength are required" },
            { status: 400 }
          )
        );
      }

      const upload = await createProfilePhotoUpload(
        user.id,
        contentType,
        contentLength
      );

      return withId(NextResponse.json({ upload }));
    } catch (error) {
      if (error instanceof ProfilePhotoValidationError) {
        return withId(
          NextResponse.json({ error: error.message }, { status: 400 })
        );
      }

      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Failed to create upload URL" }, { status: 500 })
      );
    }
  });
}
