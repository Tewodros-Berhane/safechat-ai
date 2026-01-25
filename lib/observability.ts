import crypto from "crypto";
import { NextResponse } from "next/server";

export type LogContext = { requestId: string; route: string; userId?: number };

export function createRequestId(): string {
  return crypto.randomUUID();
}

export function logError(error: unknown, context: LogContext): void {
  console.error(`[${context.route}] requestId=${context.requestId}`, error);
}

export async function withTiming<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    return await fn();
  } finally {
    const duration = Date.now() - start;
    recordMetric(name, duration);
  }
}

export function recordMetric(
  name: string,
  valueMs: number,
  tags?: Record<string, string>
): void {
  console.info("metric", { name, valueMs, ...(tags || {}) });
}

export function withRequestId<T>(
  response: NextResponse<T>,
  requestId: string
): NextResponse<T> {
  response.headers.set("x-request-id", requestId);
  return response;
}
