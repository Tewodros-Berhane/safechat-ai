import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
  },
}));

vi.mock("@/lib/observability", () => ({
  createRequestId: () => "test-request-id",
  logError: mocks.logError,
  withRequestId: <T>(response: T) => response,
  withTiming: async <T>(_name: string, fn: () => Promise<T>) => fn(),
}));

vi.useFakeTimers();
vi.setSystemTime(new Date("2026-06-04T12:00:00.000Z"));

const health = await import("@/lib/health");
const healthRoute = await import("@/app/api/health/route");
const readyRoute = await import("@/app/api/ready/route");

describe("health and readiness helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.setSystemTime(new Date("2026-06-04T12:00:00.000Z"));
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  it("builds deterministic health payloads with non-negative uptime", () => {
    vi.setSystemTime(new Date("2026-06-04T12:00:05.000Z"));

    expect(health.buildHealthPayload(Date.now() - 2_500)).toEqual({
      status: "ok",
      time: "2026-06-04T12:00:05.000Z",
      uptimeMs: 2500,
    });

    expect(health.buildHealthPayload(Date.now() + 1_000).uptimeMs).toBe(0);
  });

  it("returns an ok database check when Prisma responds", async () => {
    mocks.queryRaw.mockResolvedValue([{ ok: 1 }]);

    const result = await health.checkDatabase();

    expect(result).toEqual({
      name: "database",
      ok: true,
      latencyMs: 0,
    });
    expect(mocks.queryRaw).toHaveBeenCalled();
  });

  it("returns a degraded database check when Prisma fails", async () => {
    mocks.queryRaw.mockRejectedValue(new Error("database unavailable"));

    const result = await health.checkDatabase();

    expect(result).toEqual({
      name: "database",
      ok: false,
      latencyMs: 0,
      detail: "database unavailable",
    });
  });

  it("marks readiness ok only when every dependency check passes", () => {
    expect(
      health.buildReadyPayload([
        { name: "database", ok: true, latencyMs: 1 },
      ])
    ).toEqual({
      status: "ok",
      checks: [{ name: "database", ok: true, latencyMs: 1 }],
    });

    expect(
      health.buildReadyPayload([
        { name: "database", ok: true, latencyMs: 1 },
        { name: "redis", ok: false, latencyMs: 1, detail: "offline" },
      ])
    ).toEqual({
      status: "degraded",
      checks: [
        { name: "database", ok: true, latencyMs: 1 },
        { name: "redis", ok: false, latencyMs: 1, detail: "offline" },
      ],
    });
  });

  it("health route returns ok payloads without dependency calls", async () => {
    vi.setSystemTime(new Date("2026-06-04T12:00:03.000Z"));

    const response = await healthRoute.GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      time: "2026-06-04T12:00:03.000Z",
      uptimeMs: 3000,
    });
    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });

  it("readiness route returns 200 when dependencies are healthy", async () => {
    mocks.queryRaw.mockResolvedValue([{ ok: 1 }]);

    const response = await readyRoute.GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      checks: [{ name: "database", ok: true, latencyMs: 0 }],
    });
  });

  it("readiness route returns 503 when dependencies are unhealthy", async () => {
    mocks.queryRaw.mockRejectedValue(new Error("database unavailable"));

    const response = await readyRoute.GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      status: "degraded",
      checks: [
        {
          name: "database",
          ok: false,
          latencyMs: 0,
          detail: "database unavailable",
        },
      ],
    });
  });
});
