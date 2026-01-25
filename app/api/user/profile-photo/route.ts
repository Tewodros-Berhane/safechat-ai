import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guards";
import { createProfilePhotoUpload } from "@/lib/storage/profile-photo";

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const contentType = typeof body?.contentType === "string" ? body.contentType : "";
    const contentLength =
      typeof body?.contentLength === "number"
        ? body.contentLength
        : Number(body?.contentLength);

    if (!contentType || !Number.isFinite(contentLength)) {
      return NextResponse.json(
        { error: "contentType and contentLength are required" },
        { status: 400 }
      );
    }

    const upload = await createProfilePhotoUpload(
      user.id,
      contentType,
      contentLength
    );

    return NextResponse.json({ upload });
  } catch (error) {
    console.error("Error creating profile photo upload:", error);
    return NextResponse.json(
      { error: "Failed to create upload URL" },
      { status: 500 }
    );
  }
}
