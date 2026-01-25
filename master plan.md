# Master Plan - Safechat AI

This plan turns the current codebase findings into a staged set of fixes to improve reliability, security, and performance. It is ordered to deliver fast wins first, then deeper changes.

## High impact issues observed
- Frontend state mismatch and prop type drift cause stale profile data and TS build risk in `app/profile/components/ProfileForm.tsx` and `app/profile/page.tsx`.
- Realtime moderation listeners are duplicated, increasing work and inconsistent updates in `components/providers/RealtimeProvider.tsx` and `app/moderation/page.tsx`.
- API routes duplicate auth/session logic and lack pagination for messages/notifications in `app/api/**`.
- Moderation is done inline with requests, risky in serverless runtimes in `app/api/chats/[id]/messages/route.ts`.
- Presence relies on in-memory state and is not multi-instance safe in `pages/api/socket.ts`.
- Prisma logs all queries regardless of environment in `lib/prisma.ts`.
- Auth and profile endpoints lack validation, rate limits, and leak information in `app/api/auth/**` and `app/api/user/route.ts`.
- No tests found for critical flows.

## Goals
- Make core chat and auth flows reliable under load and multi-instance deployment.
- Reduce response times for chats, notifications, and profile endpoints.
- Eliminate security issues and data leakage risks.
- Establish a baseline test suite and monitoring signals.

## Phase 0 - Baseline and safety (1-2 days)
- Add a short README section outlining runtime requirements, env vars, and local dev start steps.
- Verify `.env` is excluded from version control and confirm secret handling.
- Add simple health and readiness endpoints if missing to support hosting checks.

Definition of done:
- Docs updated and env safety confirmed.
- Basic health endpoints respond quickly.

## Phase 1 - Auth, validation, and security (3-5 days)
- Centralize session/JWT extraction in a shared helper to remove duplication in `app/api/chats/route.ts`, `app/api/chats/[id]/messages/route.ts`, `app/api/notifications/route.ts`, `app/api/user/route.ts`, `app/api/friends/route.ts`.
- Add validation and normalization for signup/login/reset flows; enforce password policy and generic responses for forgot-password.
- Add rate limiting for auth endpoints and reset flows.
- Validate profile photo uploads (mime, size) and prefer signed URLs or object storage.

Definition of done:
- All auth endpoints validate inputs and avoid enumeration leaks.
- Shared auth middleware is used across all API routes.

## Phase 2 - Performance and scalability (4-7 days)
- Add pagination and cursor support for chat messages and notifications.
- Limit read receipt updates to a bounded window for large chats.
- Move moderation to background jobs/queue to avoid request termination.
- Gate Prisma query logging to non-prod environments.
- Introduce indexes for hot queries in `prisma/schema.prisma` (messages by chat/user, notifications by user, friend requests, read receipts).

Definition of done:
- Chat and notification APIs return bounded datasets with cursors.
- Read receipts are updated efficiently and safely.
- Query logging is disabled in production.

## Phase 3 - Realtime and presence correctness (3-5 days)
- Consolidate moderation event listeners to a single place.
- Replace in-memory presence with a shared store (Redis or similar) so multiple instances stay consistent.

Definition of done:
- Only one listener source per event type.
- Presence remains accurate across scaled instances.

## Phase 4 - Frontend correctness and UX reliability (2-4 days)
- Sync profile form state when server data updates.
- Align prop types with usage in profile components.
- Audit list rendering and memoization to avoid excessive re-renders.

Definition of done:
- Profile form updates correctly with fetched user data.
- No TS prop mismatches in profile pages.

## Phase 5 - Observability and tests (ongoing)
- Add integration tests for auth, chat messaging, moderation, notifications, and friend flows.
- Add basic error logging and trace identifiers for API routes.
- Add performance metrics for message fetch latency, notification latency, and socket connections.

Definition of done:
- Critical flows have automated tests.
- API errors are traceable with consistent logs.

## Suggested execution order
1. Phase 1 (security and auth consolidation)
2. Phase 2 (performance and scalability)
3. Phase 3 (realtime and presence)
4. Phase 4 (frontend correctness)
5. Phase 5 (tests and observability)

## Acceptance checklist
- Chat and notifications respond quickly with paging.
- Auth endpoints are validated and rate-limited.
- Presence and realtime events are consistent at scale.
- No sensitive information is leaked in API responses.
- Tests cover key flows and reduce regressions.
