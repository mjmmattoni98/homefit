# AI Features Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add opt-out, rate-limited AI weekly summaries, saved chat, sleep and exercise explanations, and goal suggestions to HomeFit.

**Architecture:** Keep all AI access server-side behind `src/lib/server/ai/`. Existing analytics modules produce compact deterministic digests; the AI SDK writes validated structured answers or streams chat responses; Svelte remote functions and a single streaming endpoint expose those capabilities to UI components.

**Tech Stack:** SvelteKit 3, Svelte 5, TypeScript, Drizzle ORM/PostgreSQL/PGlite, pg-boss, Vercel AI SDK 7, `@ai-sdk/svelte`, Zod, Vitest, Playwright browser tests, Paraglide.

**Spec:** `docs/superpowers/specs/2026-12-21-ai-features-design.md`

## Global Constraints

- `AI_GATEWAY_API_KEY` empty means no AI UI, no requests, and no AI jobs.
- AI is enabled by default per account; an explicit disabled row is authoritative.
- `HOMEFIT_AI_DAILY_LIMIT` is an integer from 1 through 10000 and defaults to 50.
- The AI SDK sees compact digests, never raw database rows, account identity, or Google payloads.
- All user-facing strings are present in English and Spanish; answers use the active locale.
- Insights and chat are user-scoped, persisted, and removable independently of fitness data.
- Button requests count against the daily limit; automatic weekly generation does not.
- Every schema change uses a generated Drizzle migration.
- Run `bun run check`, `bun run lint`, `bun run test:unit --run`, and `bunx drizzle-kit check`.

---

### Task 1: AI Configuration, Schema, and Migration

**Files:**
- Modify: `src/env.ts`
- Modify: `src/lib/server/ai/config.ts`
- Modify: `src/lib/server/config.ts`
- Modify: `src/lib/server/db/schema.ts`
- Create: `drizzle/<generated>_ai_features.sql`
- Create: `drizzle/meta/<generated>_snapshot.json`
- Modify: `.env.example`
- Test: `src/lib/server/ai/config.spec.ts`

**Interfaces:**
- Consumes: existing `AiConfig`
- Produces: `AiConfig.dailyLimit`, `aiSettings`, `aiUsage`, `aiInsight`, `aiChat`, `aiChatMessage`

- [ ] **Step 1: Write failing config and schema contract tests**

```ts
expect(loadAiConfig({ AI_GATEWAY_API_KEY: 'key', HOMEFIT_AI_MODEL: '', HOMEFIT_AI_DAILY_LIMIT: '75' }))
	.toMatchObject({ dailyLimit: 75 });
expect(() => loadAiConfig({ ...configuredEnv, HOMEFIT_AI_DAILY_LIMIT: '0' })).toThrow(
	'HOMEFIT_AI_DAILY_LIMIT'
);
```

Add schema migration tests that insert and reload one row from each AI table, assert foreign keys cascade, and assert the uniqueness and kind checks.

- [ ] **Step 2: Run the targeted tests to verify failure**

Run: `bun run test:unit --run src/lib/server/ai/config.spec.ts src/lib/server/db/migration.spec.ts`  
Expected: FAIL because `dailyLimit` and the AI tables do not exist.

- [ ] **Step 3: Implement configuration and all five tables**

Add the validated limit to the runtime config. In `schema.ts`, define:

```ts
aiSettings: { userId, enabled, locale, updatedAt }
aiUsage: { userId, day, count }
aiInsight: { id, userId, kind, subject, content, fingerprint, locale, model, createdAt }
aiChat: { id, userId, title, createdAt, updatedAt }
aiChatMessage: { id, chatId, role, parts, createdAt }
```

Use cascading `ownerId()`, checks for limits/kinds/locales, primary/unique/index keys from the spec, and typed JSON columns.

- [ ] **Step 4: Generate and inspect the migration**

Run: `bun run db:generate`  
Expected: one AI-feature migration and snapshot with no unrelated schema changes.

- [ ] **Step 5: Verify config and migration tests**

Run: `bun run test:unit --run src/lib/server/ai/config.spec.ts src/lib/server/db/migration.spec.ts`

- [ ] **Step 6: Commit**

```bash
git add src/env.ts src/lib/server/ai src/lib/server/config.ts src/lib/server/db/schema.ts \
  drizzle .env.example
git commit -m "feat: add AI feature persistence"
```

### Task 2: AI Settings, Request Usage, and Shared Errors

**Files:**
- Create: `src/lib/server/ai/errors.ts`
- Create: `src/lib/server/ai/settings.ts`
- Create: `src/lib/server/ai/usage.ts`
- Create: `src/lib/server/ai/settings.spec.ts`
- Create: `src/lib/server/ai/usage.spec.ts`
- Modify: `src/lib/server/instance.ts`
- Modify: `compose.test.yaml`

**Interfaces:**
- Consumes: Task 1 tables and `Database`
- Produces:

```ts
aiStatus(db, userId, day, configured, limit)
setAiEnabled(db, userId, enabled)
deleteAiHistory(db, userId)
recordAiLocale(db, userId, locale)
consumeAiRequest(db, userId, day, limit): Promise<boolean>
refundAiRequest(db, userId, day): Promise<void>
```

- [ ] **Step 1: Write failing PGlite tests**

Cover default-on/no-row behavior, persisted opt-out, locale upsert preserving enabled, history deletion, concurrent request consumption at the cap, local-day isolation, refund clamping to zero, and 30-day cleanup.

- [ ] **Step 2: Run the tests to verify failure**

Run: `bun run test:unit --run src/lib/server/ai/settings.spec.ts src/lib/server/ai/usage.spec.ts`  
Expected: FAIL with missing modules.

- [ ] **Step 3: Implement atomic settings and usage operations**

Use the exact `INSERT ... ON CONFLICT ... WHERE count < limit RETURNING count` shape. Refund with `count = greatest(count - 1, 0)`. `deleteAiHistory` removes chats and insights in one transaction. Add `AiDisabledError`, `AiLimitError`, `AiNotEnoughDataError`, and `AiUnavailableError` with stable codes/messages.

- [ ] **Step 4: Verify tests**

Run: `bun run test:unit --run src/lib/server/ai/settings.spec.ts src/lib/server/ai/usage.spec.ts`

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/ai compose.test.yaml src/lib/server/instance.ts
git commit -m "feat: add AI settings and usage limits"
```

### Task 3: Deterministic Digests and Fingerprints

**Files:**
- Create: `src/lib/server/ai/digests/fingerprint.ts`
- Create: `src/lib/server/ai/digests/shared.ts`
- Create: `src/lib/server/ai/digests/sleep.ts`
- Create: `src/lib/server/ai/digests/exercise.ts`
- Create: `src/lib/server/ai/digests/goals.ts`
- Create: `src/lib/server/ai/digests/weekly.ts`
- Create: `src/lib/server/ai/digests/digests.spec.ts`

**Interfaces:**
- Consumes: `loadDashboard`, `recordsByDay`, `summarizePeriod`, `sleepFactors`, `summarizeCircadian`, `sleepReadiness`, `exerciseSessions`, `summarizeExerciseProgression`, `buildRepMaxLedger`, `listScaleWeights`, `loadGoalHistory`, `listGoals`, Google Health summary queries
- Produces:

```ts
buildSleepDigest(db, userId, timeZone, period, now?)
buildExerciseDigest(db, userId, exerciseTitle)
buildGoalsDigest(db, userId, today)
buildWeeklyDigest(db, userId, timeZone, weekMonday)
fingerprint(value): string
```

- [ ] **Step 1: Write failing digest tests**

Seed PGlite with a representative sleep night, workout, goal entries, and health summaries. Assert fixed dates, rounded values, omitted IDs/payloads, stable sorted-key hashes, empty-digest classification, previous-period comparison, low-sample factor metadata, capped exercise sessions, and week Monday boundaries.

- [ ] **Step 2: Run the tests to verify failure**

Run: `bun run test:unit --run src/lib/server/ai/digests/digests.spec.ts`

- [ ] **Step 3: Implement small digest modules**

`shared.ts` rounds finite numbers, validates local ranges, and filters absent values. Each feature module owns one digest shape. `fingerprint.ts` recursively sorts object keys before SHA-256. Do not include account identity or database IDs. Exercise detail keeps the newest 12 sessions; older sessions are aggregated.

- [ ] **Step 4: Verify digest tests**

Run: `bun run test:unit --run src/lib/server/ai/digests/digests.spec.ts`

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/ai/digests
git commit -m "feat: build AI data digests"
```

### Task 4: Validated Structured Insights

**Files:**
- Create: `src/lib/server/ai/schemas.ts`
- Create: `src/lib/server/ai/prompts.ts`
- Create: `src/lib/server/ai/insights.ts`
- Create: `src/lib/server/ai/insights.spec.ts`

**Interfaces:**
- Consumes: digest builders, usage/settings, `AiModel`
- Produces:

```ts
getInsight(db, userId, kind, subject, context)
generateInsight(db, ai, userId, kind, subject, options)
acceptSuggestion(db, userId, suggestionId, today)
dismissSuggestion(db, userId, suggestionId)
```

- [ ] **Step 1: Write failing PGlite and fake-model tests**

Use `MockLanguageModelV4` to assert structured output mode, prompt locale, digest-only data, 60-second abort, insight upsert, stale detection, usage refund on model failure, invalid/duplicate goal suggestions being dropped, and idempotent accept/dismiss.

- [ ] **Step 2: Run the tests to verify failure**

Run: `bun run test:unit --run src/lib/server/ai/insights.spec.ts`

- [ ] **Step 3: Implement schemas, prompts, and insight persistence**

Use Zod schemas exactly matching the spec and `generateText({ model, output: Output.object({ schema }), prompt, abortSignal, maxRetries: 1 })`. Sanitize goals through existing goal rules and `createGoal`. Store `handled` in content; only mutate handled state through a transaction scoped to the insight owner.

- [ ] **Step 4: Verify tests**

Run: `bun run test:unit --run src/lib/server/ai/insights.spec.ts`

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/ai/{schemas.ts,prompts.ts,insights.ts,insights.spec.ts}
git commit -m "feat: generate and persist AI insights"
```

### Task 5: Saved Streaming Chat and Read-Only Tools

**Files:**
- Create: `src/lib/server/ai/chat.ts`
- Create: `src/routes/api/ai/chat/+server.ts`
- Create: `src/lib/server/ai/chat.spec.ts`
- Modify: `package.json`
- Modify: `bun.lock`

**Interfaces:**
- Consumes: `AiModel`, digest builders, health metric summaries, settings/usage, saved messages
- Produces:

```ts
listChats(db, userId)
getChat(db, userId, chatId)
createChatMessage...
buildChatTools(db, userId, today)
POST /api/ai/chat
```

- [ ] **Step 1: Install the Svelte AI SDK and inspect its local types**

Run: `bun add @ai-sdk/svelte@^4`  
Then use package type declarations to confirm `Chat`, `DefaultChatTransport`, `prepareSendMessagesRequest`, and stream response APIs.

- [ ] **Step 2: Write failing chat tests**

Cover owner isolation, first-message title trimming to 80, 200-message cap, 4,000-character cap, history conversion, each of the seven read-only tools, maximum 366-day tool range, chat creation, usage consume/refund, saved parts on finish, and user-message retention after abort.

- [ ] **Step 3: Run tests to verify failure**

Run: `bun run test:unit --run src/lib/server/ai/chat.spec.ts`

- [ ] **Step 4: Implement chat persistence, tools, and endpoint**

The endpoint accepts only `{ chatId, message }`, reloads all stored messages, creates a new chat when needed, calls `streamText` with six-step stopping, and returns `createUIMessageStreamResponse`. Tool callbacks close over `userId`; they never accept it from the client. Refund only model failures, not completed streams.

- [ ] **Step 5: Verify tests**

Run: `bun run test:unit --run src/lib/server/ai/chat.spec.ts`

- [ ] **Step 6: Commit**

```bash
git add package.json bun.lock src/lib/server/ai/chat.ts src/lib/server/ai/chat.spec.ts \
  src/routes/api/ai/chat/+server.ts
git commit -m "feat: add AI data chat"
```

### Task 6: Weekly AI Job and App Startup

**Files:**
- Create: `src/lib/server/ai/weekly.ts`
- Create: `src/lib/server/ai/weekly.spec.ts`
- Modify: `src/lib/server/jobs.ts`
- Modify: `src/hooks.server.ts`
- Modify: `src/lib/server/jobs.spec.ts`

**Interfaces:**
- Consumes: `AiConfig`, `Database`, insight generation, csv settings/time zones
- Produces: `findDueWeeklySummaries(db, now)`, `runWeeklyAiJob(db, ai, now)`, `ai-weekly` queue

- [ ] **Step 1: Write failing due-date and startup tests**

Cover Monday 07:00 in UTC and non-UTC zones, DST, disabled/default-on users, missing prior-week insight, users with and without weekly data, language fallback, 30-day usage cleanup, sequential generation, and jobs starting with AI-only config.

- [ ] **Step 2: Run tests to verify failure**

Run: `bun run test:unit --run src/lib/server/ai/weekly.spec.ts src/lib/server/jobs.spec.ts`

- [ ] **Step 3: Implement weekly scheduling**

Start pg-boss when Google Health or AI is configured. Create Google queues only with Google config; create singleton `ai-weekly` and schedule `5 * * * *` only for a worker. Generate due users one at a time without consuming account usage, log and continue on per-user failures.

- [ ] **Step 4: Verify tests**

Run: `bun run test:unit --run src/lib/server/ai/weekly.spec.ts src/lib/server/jobs.spec.ts`

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/ai/weekly.ts src/lib/server/ai/weekly.spec.ts src/lib/server/jobs.ts \
  src/lib/server/jobs.spec.ts src/hooks.server.ts
git commit -m "feat: schedule weekly AI summaries"
```

### Task 7: AI Remote API

**Files:**
- Create: `src/lib/remote/ai.remote.ts`

**Interfaces:**
- Consumes: all server AI modules, request event cookie and locale
- Produces: the exact query/command list in the approved spec

- [ ] **Step 1: Add validation and error mapping**

Validate kinds, subjects, UUIDs, locales, limits, and enabled state. Map shared AI errors to 400/403/404/429/502; never turn unexpected errors into a successful response.

- [ ] **Step 2: Implement context and refresh behavior**

Resolve the signed-in user, time zone and locale per request. `generateInsight` refreshes status and insight queries. Suggestion commands also refresh goal views. Chat list/delete operations enforce ownership through server helpers.

- [ ] **Step 3: Add focused remote tests if missing project coverage**

Test unconfigured 404, disabled 403 (except settings/status), daily limit 429, and invalid chat/insight ownership.

- [ ] **Step 4: Verify**

Run: `bun run check && bun run test:unit --run src/lib/remote/ai.remote.spec.ts`

- [ ] **Step 5: Commit**

```bash
git add src/lib/remote/ai.remote.ts src/lib/remote/ai.remote.spec.ts
git commit -m "feat: expose AI remote functions"
```

### Task 8: Shared Insight UI, Coach Page, and Chat

**Files:**
- Create: `src/lib/components/ai/AiInsightCard.svelte`
- Create: `src/lib/components/ai/AiInsightCard.svelte.spec.ts`
- Create: `src/routes/dashboard/coach/+page.svelte`
- Create: `src/routes/dashboard/coach/chat/+page.svelte`
- Create: `src/routes/dashboard/coach/chat/[id]/+page.ts`
- Create: `src/routes/dashboard/coach/chat/[id]/+page.svelte`

**Interfaces:**
- Consumes: `getAiStatus`, `getInsight`, `generateInsight`, weekly/chat remote functions, `@ai-sdk/svelte`
- Produces: state-complete shared answer card, weekly history, responsive saved-chat UI

- [ ] **Step 1: Write failing component tests for insight states**

Cover not-written, loading, complete, low-confidence, stale, rate-limited, unavailable, and not-enough-data states, plus accessible refresh/action controls.

- [ ] **Step 2: Run browser tests to verify failure**

Run: `bun run test:unit --run src/lib/components/ai/AiInsightCard.svelte.spec.ts`

- [ ] **Step 3: Implement the shared card**

Use Card/Button/Badge/Skeleton patterns, accept a typed `kind`, subject, description, and action label, query saved insight reactively, invoke the generation command, and render the AI/medical footer for every saved answer.

- [ ] **Step 4: Implement Coach and streaming chat screens**

Coach loads latest and archived weekly insights. Chat uses `Chat` with `DefaultChatTransport`, sends only the last message plus `chatId`, displays streamed/tool states, supports Stop/New/Delete, a desktop sidebar and mobile Sheet, and four localized example questions.

- [ ] **Step 5: Verify component and page checks**

Run: `bun run check && bun run test:unit --run src/lib/components/ai src/routes/dashboard/coach`

- [ ] **Step 6: Commit**

```bash
git add src/lib/components/ai src/routes/dashboard/coach
git commit -m "feat: add AI coach and chat screens"
```

### Task 9: Integrate AI into Existing Screens

**Files:**
- Modify: `src/routes/+layout.server.ts`
- Modify: `src/routes/dashboard/+layout.svelte`
- Modify: `src/routes/dashboard/+page.svelte`
- Modify: `src/routes/dashboard/exercises/+page.svelte`
- Modify: `src/routes/dashboard/today/+page.svelte`
- Create/modify goal and Today components as needed
- Modify: `src/routes/account/+page.svelte`
- Modify: existing browser specs for layout, overview, exercises, Today, and Account

**Interfaces:**
- Consumes: shared AI UI and `getAiStatus`
- Produces: conditional Coach navigation, overview/exercise cards, Today suggestion acceptance, Account settings/history controls

- [ ] **Step 1: Add failing browser tests**

Test Coach nav visibility for configured/enabled, configured/disabled, and unconfigured states; sleep/exercise card placement; Today Accept/Ignore behavior; and Account switch/history confirmation.

- [ ] **Step 2: Run targeted browser tests to verify failure**

Run the four affected page specs and the layout spec.

- [ ] **Step 3: Integrate feature visibility and cards**

Expose `aiConfigured` from the root layout only. Query account status in the dashboard layout. Add Coach to desktop/mobile nav and command palette only when enabled. Put sleep insight below the sleep figures, exercise insight in selected detail, and goal suggestions next to Manage goals.

- [ ] **Step 4: Implement Account controls**

Show AI settings whenever configured, including the privacy copy and remaining requests. Turning off hides AI elsewhere after refresh. Delete AI history requires an AlertDialog confirmation.

- [ ] **Step 5: Verify affected browser tests and Svelte diagnostics**

Run: `bun run check` and all modified `*.svelte.spec.ts` files.

- [ ] **Step 6: Commit**

```bash
git add src/routes src/lib/components
git commit -m "feat: integrate AI across HomeFit"
```

### Task 10: Localization, Privacy Documentation, and Final Verification

**Files:**
- Modify: `messages/en.json`
- Modify: `messages/es.json`
- Modify: `README.md`
- Modify: `.env.example`
- Modify: `docs/superpowers/plans/2026-12-21-ai-features.md`

**Interfaces:**
- Consumes: all generated and user-facing AI copy
- Produces: complete bilingual UI and accurate deployment/privacy documentation

- [ ] **Step 1: Add every AI message in both locales**

Compile after additions and use only generated `m.*` functions in components. Include card states, Coach/chat, navigation, settings, errors, privacy, confidence labels, and accessibility text.

- [ ] **Step 2: Rewrite the README AI section**

List the exact digest and chat data sent to Vercel AI Gateway/Anthropic, opt-out behavior, daily limit, and that AI is absent when no key is configured.

- [ ] **Step 3: Run generation, formatting, and all required validation**

```bash
bun run format
bun run check
bun run lint
bun run test:unit --run
bun run build
bunx drizzle-kit check
git diff --check
```

Expected: no errors, all tests pass, Bun production build succeeds, and Drizzle reports no drift.

- [ ] **Step 4: Mark this plan complete and commit documentation**

Update every checkbox to `- [x]`, then:

```bash
git add docs/superpowers/plans/2026-12-21-ai-features.md messages README.md .env.example
git commit -m "docs: document AI features"
```

