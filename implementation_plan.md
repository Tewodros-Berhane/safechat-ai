# Implementation Plan - Safechat AI

This document translates `master plan.md` into a step-by-step, implementation-ready blueprint. It includes a Phase 1 feature-removal step to align with the simplified scope (users + moderators only), followed by the master plan phases in order.

## Execution Order
1. Phase 1 - Feature Removal (Scope Simplification) (Already implemented so continue with phase 2)
2. Phase 2 - Baseline and safety (Master Plan Phase 0)
3. Phase 3 - Auth, validation, and security (Master Plan Phase 1)
4. Phase 4 - Performance and scalability (Master Plan Phase 2)
5. Phase 5 - Realtime and presence correctness (Master Plan Phase 3)
6. Phase 6 - Frontend correctness and UX reliability (Master Plan Phase 4)
7. Phase 7 - Observability and tests (Master Plan Phase 5)

## Phase 1 - Feature Removal (Scope Simplification)

### Objective
Remove all admin-facing UI, APIs, and role logic so the system only supports USER and MODERATOR roles.

### Proposed Changes
- Delete admin dashboards, admin stores, and admin API routes to reduce surface area.
- Replace admin role checks with moderator-only checks to enforce the new scope.
- Update role enums and TypeScript unions to remove ADMIN everywhere.
- Rename auth guard modules to match the new role model.
- Update marketing copy and UI labels to avoid admin references.

### Function Signatures
```ts
// lib/moderator-auth.ts
export async function getCurrentSessionUser(): Promise<User | null>
export async function requireModeratorUser(): Promise<User | null>

// lib/moderation.ts
export async function getModerators(): Promise<number[]>

// lib/roles.ts (new helper to remove duplicated checks)
export function isModeratorRole(role: Role | string | undefined): boolean
```

### Internal Logic / Algorithms
- `requireModeratorUser` retrieves the current session user and returns null unless `role === MODERATOR`.
- `getModerators` queries Prisma for users with role `MODERATOR` only.
- `isModeratorRole` returns `true` only when the role is exactly `MODERATOR` to prevent admin fallback behavior.

### Affected Files (Checklist)
- [ ] Delete `app/admin/**`
- [ ] Delete `app/api/admin/**`
- [ ] Delete `components/admin/**`
- [ ] Delete `stores/admin/**`
- [ ] Delete `admin_dashboard_blueprint.md`
- [ ] Update `middleware.ts`
- [ ] Update `app/auth/login/page.tsx`
- [ ] Update `components/providers/RealtimeProvider.tsx`
- [ ] Update `lib/moderation.ts`
- [ ] Update `lib/moderator-auth.ts`
- [ ] Add `lib/roles.ts`
- [ ] Update `stores/useUserStore.ts`
- [ ] Update `app/profile/components/ProfileForm.tsx`
- [ ] Update `app/profile/components/ProfileSidebar.tsx`
- [ ] Update `app/page.tsx`
- [ ] Update `prisma/schema.prisma`
- [ ] Update `types/next-auth.d.ts`

### Data Models / Schemas
- Remove `ADMIN` from `Role` enum in `prisma/schema.prisma`.
- Add a one-time migration step to remap existing `ADMIN` users to `MODERATOR` or `USER` before applying schema changes.

### Commit Message
`chore(scope): remove admin panel and role`

## Phase 2 - Baseline and safety (Master Plan Phase 0)

### Objective
Establish basic operational safety: documentation clarity, env hygiene, and health/readiness endpoints.

### Proposed Changes
- Update README with required env vars and runtime requirements; include new Redis vars if introduced later.
- Ensure `.env`/`.env.local` are in `.gitignore` and not committed.
- Add `GET /api/health` for liveness and `GET /api/ready` for readiness checks (DB ping).

### Function Signatures
```ts
// lib/health.ts
export type HealthPayload = { status: "ok"; time: string; uptimeMs: number }
export type CheckResult = { name: string; ok: boolean; latencyMs: number; detail?: string }
export type ReadyPayload = { status: "ok" | "degraded"; checks: CheckResult[] }
export function buildHealthPayload(startedAt: number): HealthPayload
export async function checkDatabase(): Promise<CheckResult>
export function buildReadyPayload(checks: CheckResult[]): ReadyPayload

// app/api/health/route.ts
export async function GET(): Promise<NextResponse>

// app/api/ready/route.ts
export async function GET(): Promise<NextResponse>
```

### Internal Logic / Algorithms
- `buildHealthPayload` calculates uptime from a cached `startedAt` timestamp.
- `checkDatabase` runs `SELECT 1` through Prisma, measures latency, and marks ok/degraded.
- `buildReadyPayload` returns `ok` only if all checks pass; otherwise `degraded`.

### Affected Files (Checklist)
- [ ] Update `README.md`
- [ ] Update `.gitignore`
- [ ] Add `lib/health.ts`
- [ ] Add `app/api/health/route.ts`
- [ ] Add `app/api/ready/route.ts`

### Data Models / Schemas
- None.

### Commit Message
`feat(ops): add health and readiness endpoints`

## Phase 3 - Auth, validation, and security (Master Plan Phase 1)

### Objective
Centralize authentication logic, enforce strict input validation, and add rate limiting and secure uploads.

### Proposed Changes
- Create a shared auth module for session extraction and role guards to remove duplication.
- Add request validation and normalization with Zod for all auth and profile routes.
- Add Redis-backed rate limiting for signup, login, forgot-password, and reset-password routes.
- Harden password reset flow with generic responses to prevent account enumeration.
- Replace direct profile photo uploads with signed object storage uploads.

### Function Signatures
```ts
// lib/auth/session.ts
export async function getSessionFromCookies(): Promise<Session | null>
export async function getNextAuthSession(): Promise<Session | null>
export async function getCurrentUser(): Promise<User | null>

// lib/auth/guards.ts
export async function requireUser(): Promise<User | null>
export async function requireModerator(): Promise<User | null>

// lib/validation/auth.ts
export type SignupInput = { username: string; email: string; password: string }
export type LoginInput = { email: string; password: string }
export type ResetInput = { token: string; password: string }
export type ProfileInput = { username?: string; email?: string }
export function parseSignupInput(input: unknown): SignupInput
export function parseLoginInput(input: unknown): LoginInput
export function parseResetInput(input: unknown): ResetInput
export function parseProfileInput(input: unknown): ProfileInput

// lib/rate-limit.ts
export type RateLimitResult = { ok: boolean; remaining: number; resetAt: number }
export type RateLimitOptions = { key: string; limit: number; windowSeconds: number }
export async function rateLimit(options: RateLimitOptions): Promise<RateLimitResult>

// lib/storage/profile-photo.ts
export type SignedUpload = { uploadUrl: string; publicUrl: string; key: string; expiresAt: string }
export async function createProfilePhotoUpload(
  userId: number,
  contentType: string,
  contentLength: number
): Promise<SignedUpload>
```

### Internal Logic / Algorithms
- `getSessionFromCookies` reads the NextAuth cookie and decodes JWT; `getNextAuthSession` calls `getServerSession`.
- `getCurrentUser` resolves session to a `User` via Prisma by email; guards return null on missing role.
- Zod schemas normalize email to lowercase, trim whitespace, and enforce password rules.
- `rateLimit` uses a Redis sliding window and returns `429` with reset time when exceeded.
- `createProfilePhotoUpload` generates a unique object key, validates size/type, and returns a signed PUT URL plus public URL.

### Affected Files (Checklist)
- [ ] Add `lib/auth/session.ts`
- [ ] Add `lib/auth/guards.ts`
- [ ] Add `lib/validation/auth.ts`
- [ ] Add `lib/rate-limit.ts`
- [ ] Add `lib/storage/profile-photo.ts`
- [ ] Update `app/api/auth/signup/route.ts`
- [ ] Update `app/api/auth/forgot-password/route.ts`
- [ ] Update `app/api/auth/reset-password/route.ts`
- [ ] Update `app/api/auth/[...nextauth]/route.ts`
- [ ] Update `app/api/user/route.ts`
- [ ] Update `app/api/user/password/route.ts`
- [ ] Update `app/api/friends/route.ts`
- [ ] Update `app/api/notifications/route.ts`
- [ ] Update `app/api/chats/route.ts`
- [ ] Update `app/api/chats/[id]/messages/route.ts`
- [ ] Update `package.json` (add `zod`, `@upstash/redis`, `@upstash/ratelimit`, `@aws-sdk/client-s3`)

### Data Models / Schemas
- None required. `User.profilePic` continues storing the public URL.

### Commit Message
`feat(auth): centralize session guards and add validation`

## Phase 4 - Performance and scalability (Master Plan Phase 2)

### Objective
Reduce load on chat and notification endpoints, remove expensive read receipt updates, and make moderation resilient.

### Proposed Changes
- Add cursor-based pagination for messages and notifications with bounded limits.
- Update read receipts in a bounded window (default 50) instead of all unread messages.
- Move moderation processing to a Redis-backed job queue.
- Gate Prisma query logging to non-production.
- Add indexes for hot queries in Prisma schema.

### Function Signatures
```ts
// lib/pagination.ts
export type PaginationParams = { limit: number; cursor?: number }
export type PageResult<T> = { items: T[]; nextCursor?: number }
export function parsePaginationParams(searchParams: URLSearchParams, defaultLimit: number): PaginationParams

// lib/messages.ts
export async function listMessagesPage(
  chatId: number,
  userId: number,
  params: PaginationParams
): Promise<PageResult<MessageDTO>>
export async function markMessagesRead(
  userId: number,
  chatId: number,
  messageIds: number[]
): Promise<MessageReadReceipt[]>

// lib/notifications.ts
export async function listNotificationsPage(
  userId: number,
  params: PaginationParams,
  unreadOnly: boolean
): Promise<PageResult<NotificationDTO>>

// lib/queue/moderation.ts
export type ModerationJob = {
  messageId: number
  chatId: number
  userId: number
  messageText: string
  createdAt: string
}
export async function enqueueModerationJob(job: ModerationJob): Promise<void>
export async function processModerationJob(job: ModerationJob): Promise<void>
```

### Internal Logic / Algorithms
- Pagination uses `id` as cursor and `take = limit + 1` to compute `nextCursor` without extra queries.
- The messages API returns messages in chronological order after reversing the page if fetched desc.
- Read receipts are updated only for the most recent unread messages (e.g., last 50) to avoid wide updates.
- Moderation jobs are enqueued after message create; a worker consumes jobs and updates message flags, creates `FlaggedMessage`, and emits `moderation:flagged`.
- Prisma logging is enabled only in non-production via `process.env.NODE_ENV` or `PRISMA_LOG_LEVEL`.

### Affected Files (Checklist)
- [ ] Add `lib/pagination.ts`
- [ ] Add `lib/messages.ts`
- [ ] Update `lib/notifications.ts`
- [ ] Add `lib/queue/moderation.ts`
- [ ] Add `app/api/moderation/worker/route.ts` (or a worker entrypoint)
- [ ] Update `app/api/chats/[id]/messages/route.ts`
- [ ] Update `app/api/notifications/route.ts`
- [ ] Update `lib/moderation.ts`
- [ ] Update `lib/prisma.ts`
- [ ] Update `prisma/schema.prisma`

### Data Models / Schemas
- Add indexes:
  - `Message`: `@@index([chatId, createdAt])`
  - `Notification`: `@@index([userId, createdAt])`
  - `MessageReadReceipt`: `@@index([userId, messageId])`
  - `FriendRequest`: `@@index([receiverId, status])`
  - `FlaggedMessage`: `@@index([messageId])`

### Commit Message
`feat(perf): add pagination and background moderation`

## Phase 5 - Realtime and presence correctness (Master Plan Phase 3)

### Objective
Guarantee correct moderation events and consistent presence across multiple instances.

### Proposed Changes
- Consolidate moderation socket event handling into a single source (RealtimeProvider).
- Replace in-memory presence tracking with Redis-backed presence state.
- Use TTL-based presence keys and heartbeat updates to avoid stale online status.

### Function Signatures
```ts
// lib/presence-store.ts
export type PresenceState = { isOnline: boolean; lastSeen: string }
export interface PresenceStore {
  setOnline(userId: number, ttlSeconds: number): Promise<void>
  setOffline(userId: number): Promise<void>
  get(userId: number): Promise<PresenceState | null>
}

// pages/api/socket.ts
export function registerSocketHandlers(io: Server): void
```

### Internal Logic / Algorithms
- On socket register, set `presence:{userId}` with TTL (e.g., 120s) and broadcast `presence:update`.
- On heartbeat, refresh TTL without re-broadcasting unless state changes.
- On disconnect, mark offline and broadcast; if TTL expires without heartbeat, treat as offline.

### Affected Files (Checklist)
- [ ] Add `lib/presence-store.ts`
- [ ] Add `lib/redis.ts` (shared client for rate limiting, queue, presence)
- [ ] Update `pages/api/socket.ts`
- [ ] Update `components/providers/RealtimeProvider.tsx`
- [ ] Update `app/moderation/page.tsx`

### Data Models / Schemas
- None.

### Commit Message
`feat(realtime): centralize moderation events and redis presence`

## Phase 6 - Frontend correctness and UX reliability (Master Plan Phase 4)

### Objective
Fix profile UI state sync and reduce unnecessary renders in chat lists.

### Proposed Changes
- Sync profile form state when user data changes.
- Align profile prop types to prevent TS mismatches.
- Memoize large list rendering in chat and message components.

### Function Signatures
```ts
// app/profile/components/ProfileForm.tsx
export function ProfileForm(props: ProfileFormProps): JSX.Element

// app/profile/components/useProfileFormState.ts (optional helper)
export type ProfileFormState = { username: string; email: string }
export function useProfileFormState(
  username: string,
  email: string
): { formData: ProfileFormState; setFormData: React.Dispatch<React.SetStateAction<ProfileFormState>> }

// app/chat/components/ChatSidebar.tsx
export function ChatSidebar(props: ChatSidebarProps): JSX.Element
```

### Internal Logic / Algorithms
- Use `useEffect` to update local form state whenever `username` or `email` props change.
- Convert repeated role-label logic to a shared helper to avoid divergence.
- Wrap message and chat row components with `React.memo` and memoize derived lists via `useMemo`.

### Affected Files (Checklist)
- [ ] Update `app/profile/components/ProfileForm.tsx`
- [ ] Update `app/profile/page.tsx`
- [ ] Update `app/profile/components/ProfileSidebar.tsx`
- [ ] Update `app/chat/components/ChatSidebar.tsx`
- [ ] Update `app/chat/components/ChatWindow.tsx`
- [ ] Update `app/chat/components/MessageBubble.tsx`

### Data Models / Schemas
- None.

### Commit Message
`fix(ui): sync profile state and reduce re-renders`

## Phase 7 - Observability and tests (Master Plan Phase 5)

### Objective
Add reliable test coverage and basic observability for API performance and errors.

### Proposed Changes
- Add a test runner (Vitest) and integration test utilities for API routes.
- Standardize logging with request IDs and timing metrics.
- Track message fetch latency, notification latency, and socket connection timings.

### Function Signatures
```ts
// lib/observability.ts
export type LogContext = { requestId: string; route: string; userId?: number }
export function createRequestId(): string
export function logError(error: unknown, context: LogContext): void
export async function withTiming<T>(name: string, fn: () => Promise<T>): Promise<T>
export function recordMetric(name: string, valueMs: number, tags?: Record<string, string>): void

// tests/helpers.ts
export async function createTestUser(input: { username: string; email: string; password: string }): Promise<User>
export async function createTestChat(userAId: number, userBId: number): Promise<Chat>
export async function sendTestMessage(
  chatId: number,
  userId: number,
  messageText: string
): Promise<Message>
```

### Internal Logic / Algorithms
- `createRequestId` uses `crypto.randomUUID()` and injects `x-request-id` into responses.
- `withTiming` measures duration and emits metrics via `recordMetric`.
- API handlers wrap main logic with `withTiming` and `logError` for consistent observability.
- Tests use helper factories to seed data and validate route behavior for auth, chat, moderation, and notifications.

### Affected Files (Checklist)
- [ ] Add `lib/observability.ts`
- [ ] Update `app/api/**` routes to log errors and timings
- [ ] Add `vitest.config.ts`
- [ ] Add `tests/**`
- [ ] Update `package.json` scripts (`test`, `test:watch`)
- [ ] Update `README.md` with test instructions

### Data Models / Schemas
- None.

### Commit Message
`test(core): add integration tests and observability`
