import { NotificationType, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { emitToUsers } from "@/lib/socket";
import { createRealtimeNotification } from "@/lib/notifications";
import { InferenceClient } from "@huggingface/inference";

export type ModerationCategory =
  | "harassment"
  | "spam"
  | "toxicity"
  | "self-harm"
  | "hate-speech"
  | "other";

export interface ModerationResult {
  isFlagged: boolean;
  label: string;
  category: ModerationCategory;
  score: number;
  modelUsed: string;
  summary: string;
}

export interface ModerationContextItem {
  sender: string;
  text: string;
  timestamp: string;
  isFlagged?: boolean;
}

export interface FlaggedMessageEvent {
  chatId: number;
  messageId: number;
  sender: string;
  senderId: number;
  text: string;
  score: number;
  category: ModerationCategory;
  timestamp: string;
  status: "pending" | "reviewed";
  origin: "ai" | "user-report";
  aiSummary?: string;
  notes?: string;
  context?: ModerationContextItem[];
}

type ModelConfig = {
  model: string;
  threshold: number;
};

const DEFAULT_MODEL =
  process.env.HF_MODERATION_MODEL ||
  process.env.HUGGINGFACE_MODERATION_MODEL ||
  undefined;

const FALLBACK_MODEL = process.env.HF_FALLBACK_MODERATION_MODEL || "unitary/toxic-bert";

const getBaseUrl = () =>
  process.env.HF_API_BASE ||
  process.env.HUGGINGFACE_API_BASE ||
  "https://router.huggingface.co";

const DEFAULT_THRESHOLD = Number(process.env.MODERATION_THRESHOLD ?? 0.85);

const SAFE_LABELS = [
  "neutral",
  "safe",
  "clean",
  "ok",
  "acceptable",
  "not toxic",
  "not_toxic",
  "label_0",
  "none",
  "normal",
];

const normalizeModerationLabel = (label: string) =>
  label.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");

const SAFE_LABEL_SET = new Set(SAFE_LABELS.map(normalizeModerationLabel));

const CATEGORY_MATCHERS: Array<[RegExp, ModerationCategory]> = [
  [/(self[-\s]?harm|suicide)/i, "self-harm"],
  [/(hate|identity[_-]?hate|racis|bigot)/i, "hate-speech"],
  [/(harass|insult|threat)/i, "harassment"],
  [/(spam|advert|promo)/i, "spam"],
  [/(toxic|obscene|abuse|violence)/i, "toxicity"],
];

async function getActiveModel(): Promise<ModelConfig> {
  return {
    model: DEFAULT_MODEL ?? "",
    threshold: DEFAULT_THRESHOLD,
  };
}

function mapLabelToCategory(label: string): ModerationCategory {
  const normalized = label.toLowerCase().replace(/[^a-z0-9_-]/g, " ");
  for (const [matcher, category] of CATEGORY_MATCHERS) {
    if (matcher.test(normalized)) {
      return category;
    }
  }
  return "other";
}

export function isSafeModerationLabel(label: string) {
  return SAFE_LABEL_SET.has(normalizeModerationLabel(label));
}

function pickTopPrediction(data: unknown): { label: string; score: number } | null {
  const candidates: Array<{ label?: unknown; score?: unknown }> = [];

  if (Array.isArray(data)) {
    const flat = data.flat();
    flat.forEach((item) => {
      if (typeof item === "object" && item !== null) {
        candidates.push(item as { label?: unknown; score?: unknown });
      }
    });
  } else if (typeof data === "object" && data !== null) {
    candidates.push(data as { label?: unknown; score?: unknown });
  }

  const withScores = candidates
    .map((item) => ({
      label: typeof item.label === "string" ? item.label : undefined,
      score: typeof item.score === "number" ? item.score : undefined,
    }))
    .filter((item): item is { label: string; score: number } => Boolean(item.label) && typeof item.score === "number");

  if (!withScores.length) {
    return null;
  }

  return withScores.sort((a, b) => b.score - a.score)[0];
}

function encodeModelPath(model: string) {
  return model
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export async function runModerationCheck(messageText: string): Promise<ModerationResult | null> {
  const apiKey = process.env.HUGGINGFACE_API_KEY || process.env.HF_API_KEY;
  if (!apiKey) {
    console.warn("Hugging Face API key missing; skipping moderation check.");
    return null;
  }

  const { model, threshold } = await getActiveModel();
  if (!model) {
    console.warn("Hugging Face moderation model missing; skipping moderation check.");
    return null;
  }

  try {
    const client = new InferenceClient(apiKey);
    const base = getBaseUrl().replace(/\/$/, "");
    const classify = async (modelId: string) => {
      const endpointUrl = `${base}/hf-inference/models/${encodeModelPath(modelId)}`;
      return client.textClassification({
        endpointUrl,
        inputs: messageText,
        parameters: { wait_for_model: true },
      });
    };

    let usedModel = model;
    let data: unknown;

    try {
      data = await classify(model);
    } catch (err) {
      const message = (err as Error)?.message || String(err);
      const unavailable =
        /Not Found/i.test(message) ||
        /inference provider information/i.test(message) ||
        /providerId/i.test(message) ||
        /Model .* does not exist/i.test(message);

      if (!unavailable || !FALLBACK_MODEL || FALLBACK_MODEL === model) {
        throw err;
      }

      console.warn(
        `Primary moderation model '${model}' not available on router; falling back to '${FALLBACK_MODEL}'.`
      );
      usedModel = FALLBACK_MODEL;
      data = await classify(FALLBACK_MODEL);
    }

    const top = pickTopPrediction(data);
    if (!top) {
      console.warn("Hugging Face moderation returned no predictions.");
      return null;
    }

    const category = mapLabelToCategory(top.label);
    const safe = isSafeModerationLabel(top.label);
    const isFlagged = !safe && top.score >= threshold && category !== "other";
    const summary = isFlagged
      ? `Flagged as ${category} with ${(top.score * 100).toFixed(1)}% confidence via ${usedModel}.`
      : `Marked safe by ${usedModel} (${(top.score * 100).toFixed(1)}% for ${top.label}).`;

    return {
      isFlagged,
      label: top.label,
      category,
      score: top.score,
      modelUsed: usedModel,
      summary,
    };
  } catch (error) {
    console.error("Error during Hugging Face moderation call:", error);
    return null;
  }
}

export async function getModerators(): Promise<number[]> {
  const moderators = await prisma.user.findMany({
    where: { role: Role.MODERATOR },
    select: { id: true },
  });
  return moderators.map((mod) => mod.id);
}

export async function buildMessageContext(chatId: number, limit = 5): Promise<ModerationContextItem[]> {
  const safeLimit = Math.min(Math.max(1, limit), 20);
  const messages = await prisma.message.findMany({
    where: { chatId },
    include: {
      user: {
        select: {
          id: true,
          username: true,
          email: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: safeLimit,
  });

  return messages
    .reverse()
    .map((msg) => ({
      sender: msg.user?.username || msg.user?.email || `User ${msg.userId}`,
      text: msg.messageText,
      timestamp: msg.createdAt.toISOString(),
      isFlagged: msg.isFlagged,
    }))
    .filter(Boolean);
}

export async function emitFlaggedMessageToModerators(event: FlaggedMessageEvent) {
  const moderatorIds = await getModerators();
  if (moderatorIds.length === 0) {
    return;
  }
  emitToUsers(moderatorIds, "moderation:flagged", event);
}

export async function notifyUserModeration(
  userId: number,
  content: string,
  messageId?: number,
  chatId?: number
) {
  await createRealtimeNotification({
    userId,
    type: NotificationType.MODERATION,
    title: "Moderation notice",
    content,
    messageId,
    chatId,
  });
}
