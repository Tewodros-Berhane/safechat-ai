import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireModeratorUser } from "@/lib/moderator-auth";
import type { ModerationCategory } from "@/lib/moderation";

const categoryOptions: ModerationCategory[] = [
  "harassment",
  "spam",
  "toxicity",
  "self-harm",
  "hate-speech",
  "other",
];

const normalizeCategory = (value?: string | null): ModerationCategory => {
  if (!value) return "other";
  const lower = value.toLowerCase();
  if (lower.includes("self")) return "self-harm";
  if (lower.includes("hate")) return "hate-speech";
  if (lower.includes("harass")) return "harassment";
  if (lower.includes("spam")) return "spam";
  if (lower.includes("tox")) return "toxicity";
  return categoryOptions.includes(lower as ModerationCategory) ? (lower as ModerationCategory) : "other";
};

export async function GET() {
  const moderator = await requireModeratorUser();
  if (!moderator) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const flagged = await prisma.flaggedMessage.findMany({
    include: {
      message: {
        include: {
          user: {
            select: {
              id: true,
              username: true,
              email: true,
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  const messages = flagged.map((item) => {
    const category = normalizeCategory(item.toxicityCategory || item.message.toxicityCategory);
    const status = item.flaggedById ? "reviewed" : "pending";
    const score = item.confidence ?? item.message.toxicityScore ?? 0;
    const sender =
      item.message.user?.username ||
      item.message.user?.email ||
      `User ${item.message.userId}`;

    return {
      chatId: item.message.chatId,
      messageId: item.messageId,
      sender,
      senderId: item.message.userId,
      text: item.message.messageText,
      score,
      category,
      timestamp: item.message.createdAt.toISOString(),
      status,
      origin: "ai" as const,
      aiSummary: item.toxicityCategory
        ? `AI flagged as ${category} (${Math.round(score * 100)}% confidence).`
        : "AI flagged this message for review.",
      notes: "",
      context: [],
    };
  });

  return NextResponse.json({
    messages,
  });
}
