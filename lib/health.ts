import { prisma } from "@/lib/prisma";

export type HealthPayload = { status: "ok"; time: string; uptimeMs: number };
export type CheckResult = { name: string; ok: boolean; latencyMs: number; detail?: string };
export type ReadyPayload = { status: "ok" | "degraded"; checks: CheckResult[] };

export function buildHealthPayload(startedAt: number): HealthPayload {
  const now = Date.now();
  return {
    status: "ok",
    time: new Date(now).toISOString(),
    uptimeMs: Math.max(0, now - startedAt),
  };
}

export async function checkDatabase(): Promise<CheckResult> {
  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { name: "database", ok: true, latencyMs: Date.now() - start };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown error";
    return { name: "database", ok: false, latencyMs: Date.now() - start, detail };
  }
}

export function buildReadyPayload(checks: CheckResult[]): ReadyPayload {
  const status = checks.every((check) => check.ok) ? "ok" : "degraded";
  return { status, checks };
}
