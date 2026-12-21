# AI Features Design

**Date:** 2026-12-21

**Status:** Approved for implementation planning

## Summary

HomeFit already carries an AI SDK setup (`src/lib/server/ai/`) that no feature uses. This design adds five features on top of it:

1. **Weekly summary** — a short review of the past week's sleep, training, health and goals with 2–3 suggestions. Written automatically every Monday morning and on request; past weeks are kept.
2. **Chat with your data** — questions such as "Do I sleep worse after leg day?" answered from the user's own data through read-only lookup tools. Chats are saved.
3. **Exercise coach** — on the exercise page, explains a lift's trend, spots plateaus and suggests weight or reps for the next session.
4. **Sleep explainer** — on the overview, explains the sleep figures and note effects for the selected period, saying how reliable each finding is.
5. **Goal suggestions** — proposes daily goals from recent activity; each can be accepted (creating the goal) or ignored.

The server calculates every number with the existing analytics code and sends the model a compact, prepared summary ("digest"). The model writes the explanation; it never sees raw tables.

## Goals

- Every feature works in English and Spanish, answering in the language the app shows.
- AI is on by default for every account once `AI_GATEWAY_API_KEY` is set, and each account can turn it off in Account settings.
- Button features (weekly summary on request, exercise coach, sleep explainer, goal suggestions) run only on a button press. Their answer is saved and shown until the underlying data changes.
- Spending is capped by a per-account daily request limit, `HOMEFIT_AI_DAILY_LIMIT` (default 50).
- Numbers in answers come from HomeFit's calculations, not from the model.
- Nothing about AI appears, runs or is sent when `AI_GATEWAY_API_KEY` is empty.

## Non-goals

- Tools that change data from chat (creating goals, deleting records). Chat is read-only; goal creation happens only through the explicit Accept button.
- Sending raw rows, Google Health payloads or the user's name, email or ids to the model.
- Medical diagnosis or advice.
- Push notifications or emails for the weekly summary.
- Choosing a model per feature or per account. `HOMEFIT_AI_MODEL` applies to everything.
- Image, voice or file input in chat.

## Configuration

- Existing: `AI_GATEWAY_API_KEY` (empty disables everything) and `HOMEFIT_AI_MODEL` (default `anthropic/claude-sonnet-5.5`).
- New: `HOMEFIT_AI_DAILY_LIMIT`, integer 1–10000, default 50. Declared and validated in `src/env.ts`, documented in `.env.example` and the README.
- `aiConfig` (`src/lib/server/config.ts`) gains `dailyLimit`. `aiConfig === null` means AI is not configured.
- The test stack keeps refusing to start when `AI_GATEWAY_API_KEY` is set.

## Data Model

Five new tables in `src/lib/server/db/schema.ts`, delivered in one migration generated with `bun run db:generate`. Every table cascades on user deletion through `ownerId()`.

### `ai_settings`

| Column       | Type             | Notes                                                       |
| ------------ | ---------------- | ----------------------------------------------------------- |
| `user_id`    | text PK FK       | `ownerId()`                                                 |
| `enabled`    | boolean          | default `true`                                              |
| `locale`     | text, nullable   | `en` or `es`; the language of the account's last AI request |
| `updated_at` | timestamptz      | default `now()`                                             |

No row means AI is **on** and the locale is unknown (the weekly job then uses `en`). Every AI request upserts `locale` without changing `enabled`.

### `ai_usage`

| Column    | Type      | Notes                                 |
| --------- | --------- | ------------------------------------- |
| `user_id` | text FK   | `ownerId()`                           |
| `day`     | date      | local day in the request's time zone  |
| `count`   | integer   | requests used that day, `>= 0`        |

Primary key `(user_id, day)`. Consuming a request is one statement:

```sql
insert into ai_usage (user_id, day, count) values ($1, $2, 1)
on conflict (user_id, day) do update set count = ai_usage.count + 1
where ai_usage.count < $limit
returning count
```

No returned row means the limit is reached. A failed model call gives the request back with `count = greatest(count - 1, 0)`. The day comes from the time zone cookie, resolved with `resolveTimeZone` and `localDate`, so "tomorrow" means the user's midnight. The automatic weekly summary does not consume requests. Rows older than 30 days are deleted by the `ai-weekly` job (see Weekly job).

### `ai_insight`

| Column        | Type        | Notes                                                                        |
| ------------- | ----------- | ---------------------------------------------------------------------------- |
| `id`          | uuid PK     |                                                                              |
| `user_id`     | text FK     | `ownerId()`                                                                  |
| `kind`        | text        | check in (`weekly`, `sleep`, `exercise`, `goals`)                            |
| `subject`     | text        | `weekly`: the week's Monday (`YYYY-MM-DD`); `sleep`: the period (`7`, `30`, `90`, `365`, `all`); `exercise`: the exercise title; `goals`: empty string |
| `content`     | jsonb       | the structured answer for that kind (see Answer structures)                  |
| `fingerprint` | text        | SHA-256 hex of the digest that produced it                                   |
| `locale`      | text        | `en` or `es`                                                                 |
| `model`       | text        | the model id used                                                            |
| `created_at`  | timestamptz | default `now()`                                                              |

Unique index `(user_id, kind, subject)`; writing again replaces the row. Weekly summaries get one row per week, which is how past weeks are kept. Index `(user_id, kind, created_at desc)` serves the weekly list.

### `ai_chat`

| Column       | Type        | Notes                                           |
| ------------ | ----------- | ----------------------------------------------- |
| `id`         | uuid PK     |                                                 |
| `user_id`    | text FK     | `ownerId()`                                     |
| `title`      | text        | first question, trimmed to 80 characters        |
| `created_at` | timestamptz | default `now()`                                 |
| `updated_at` | timestamptz | default `now()`, bumped on each saved message   |

Index `(user_id, updated_at desc)`.

### `ai_chat_message`

| Column       | Type        | Notes                                             |
| ------------ | ----------- | ------------------------------------------------- |
| `id`         | text PK     | AI SDK UI message id                              |
| `chat_id`    | uuid FK     | references `ai_chat.id`, cascade on delete        |
| `role`       | text        | check in (`user`, `assistant`)                    |
| `parts`      | jsonb       | AI SDK `UIMessage` parts                          |
| `created_at` | timestamptz | `clock_timestamp()` so order within a request holds |

Index `(chat_id, created_at)`. A chat keeps at most 200 messages; beyond that, sending returns 400 and the UI offers a new chat. A user message is at most 4,000 characters.

## Server

All new server code lives in `src/lib/server/ai/` and takes a Drizzle `Database` so it can be tested against PGlite.

### Digests (`digests/`)

Each digest loader reads through existing server modules and pure helpers, and returns plain JSON: numbers rounded to sensible precision, local `YYYY-MM-DD` dates, no ids, names or emails. Exercise titles, goal names and Sleep Cycle note texts are included because answers need them.

| Digest     | Input                     | Built from                                                                                                   |
| ---------- | ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `sleep`    | period                    | `loadDashboard` data → `summarizePeriod`, `sleepFactors` (effect, sample sizes, p-values), `summarizeCircadian`, `sleepReadiness`, previous-period comparison |
| `exercise` | exercise title            | `exerciseSessions`, `listScaleWeights` → `summarizeExerciseProgression`, `buildRepMaxLedger`; last 12 sessions in detail, older ones aggregated |
| `goals`    | —                         | `loadGoalHistory`, `listGoals`, current schedule; last 28 days of Today entries; recent training days        |
| `weekly`   | week Monday               | the week Monday–Sunday versus the 4 weeks before: sleep summary, training days/volume/top lifts, goal completion and streak, Google Health daily summaries (resting heart rate, HRV, steps, weight) when present |

`fingerprint(digest)` serializes with sorted keys and hashes with SHA-256 (`node:crypto`). A digest with no data at all is reported as empty, and generation is refused with a "not enough data yet" message instead of calling the model.

### Answer structures (`schemas.ts`)

Defined with `zod` (already a dependency; the AI SDK converts it to JSON Schema natively). The rest of the app keeps valibot.

- `sleep`, `exercise`, `weekly`: `{ headline: string ≤ 120, points: { text: string ≤ 300, confidence: 'high' | 'medium' | 'low' }[] 3–5, suggestions: string ≤ 200 [] 2–3 }`. `exercise` adds `nextSession: { weightKg: number | null, reps: number | null, note: string ≤ 200 } | null`.
- `goals`: `{ suggestions: { id: string, name: 1–100 chars, unit: 'minutes' | 'reps' | 'seconds', target: integer 1–10000, reason: string ≤ 200 }[] 1–4 }`, plus server-side state `{ handled: Record<id, 'accepted' | 'dismissed'> }` stored in the same `content`.

### Prompts (`prompts.ts`)

A shared system prompt plus one block per kind. Shared rules:

- Use only the numbers in the provided data; never invent figures or dates.
- Mark findings from small samples (fewer than 10 nights per group) or non-significant effects (p ≥ 0.05) as low confidence, and say so plainly.
- Never diagnose. For worrying patterns, suggest seeing a doctor.
- Answer in the requested language (`en` → English, `es` → Spanish).
- Be brief and concrete; prefer one actionable suggestion over several vague ones.

Exercise suggestions stay within ±5% load or ±2 reps of the last session. Goal suggestions must not duplicate an existing goal's name and must respect the existing goal rules.

### Insights (`insights.ts`)

- `getInsight(db, userId, kind, subject)` → `{ content, createdAt, locale, model, stale } | null`. `stale` compares the saved fingerprint with a freshly built digest (no model call).
- `generateInsight(db, ai, userId, kind, subject, { locale, day, countUsage })`:
  1. Build the digest; refuse if empty.
  2. Consume one request (skipped for the weekly job).
  3. `generateText` with `Output.object` for that kind's schema, the system prompt, the digest as JSON in the prompt, `maxRetries: 1` and a 60-second abort.
  4. Validate the result; for `goals`, drop suggestions that fail goal validation or duplicate existing names, and fail if none remain.
  5. Upsert into `ai_insight`; upsert `ai_settings.locale`.
  6. On any failure after step 2, give the request back and rethrow as `AiUnavailableError`.
- `acceptSuggestion(db, userId, suggestionId, context)` creates the goal with the existing `createGoal` and records `accepted`; `dismissSuggestion` records `dismissed`. Both are idempotent.

### Chat (`chat.ts`, `src/routes/api/ai/chat/+server.ts`)

- `POST /api/ai/chat` with `{ chatId: string | null, message: UIMessage }`. The client sends only the new user message; the server loads earlier messages from `ai_chat_message`, so history cannot be forged.
- Checks: signed in, AI configured and enabled, message length, chat ownership, message cap, then consumes one request.
- A `null` `chatId` creates a chat titled from the first question; the response header `X-Chat-Id` returns its id.
- `streamText` with `convertToModelMessages`, `stopWhen: isStepCount(6)`, `abortSignal: request.signal`, and these read-only tools, each closed over the signed-in user id and limited to ranges of at most 366 days:

| Tool                            | Returns                                                                  |
| ------------------------------- | ------------------------------------------------------------------------ |
| `sleepSummary(from, to)`        | period summary for that range                                            |
| `compareSleep(by)`              | `by` in `training`, `note`, `weekday`: grouped means with sample sizes and p-values from `sleepFactors` / stats helpers |
| `trainingSummary(from, to)`     | training days, volume, sets and top exercises                            |
| `listExercises()`               | exercise titles with session counts and last date                        |
| `exerciseProgress(title)`       | the exercise digest                                                      |
| `healthMetric(type, from, to)`  | Google Health daily summaries for one metric type                        |
| `goalHistory(from, to)`         | goal completion per day and streaks                                      |

- On finish, the user message and the assistant message are saved and `updated_at` is bumped. If the client disconnects, the model call is aborted and only the user message is kept.
- The stream is returned with `createUIMessageStreamResponse({ stream: toUIMessageStream(...) })`. Tool results are not stored beyond the assistant message's parts.

### Settings and usage (`settings.ts`, `usage.ts`)

- `aiStatus(db, userId, day)` → `{ configured, enabled, remaining, limit }`.
- `setAiEnabled(db, userId, enabled)`; `deleteAiHistory(db, userId)` deletes `ai_insight` and `ai_chat` rows for the user.
- `consumeAiRequest` / `refundAiRequest` as described in the data model.

### Weekly job (`src/lib/server/jobs.ts`, `src/lib/server/ai/weekly.ts`)

- Today `src/hooks.server.ts` starts pg-boss only when Google Health is configured. It changes to start pg-boss when Google Health **or** AI is configured. `JobsOptions.googleHealth` becomes `GoogleHealthConfig | null` and `JobsOptions` gains `ai: AiConfig | null`; the Google Health queues, schedules and workers are created only when `googleHealth` is not null, so behaviour without AI is unchanged.
- New singleton queue `ai-weekly`, scheduled `5 * * * *`, created and worked only when the instance is a worker and `ai` is not null. Each run also deletes `ai_usage` rows older than 30 days.
- `findDueWeeklySummaries(db, now)` returns users where AI is enabled (no row or `enabled = true`), the local time in their `csv_settings.time_zone` (default `UTC`) is Monday 07:00 or later, there is no `weekly` insight for the previous Monday, and the previous week has at least one sleep night, workout, goal entry or health summary.
- Each due user is generated one at a time with `countUsage: false` and locale from `ai_settings.locale ?? 'en'`. A failure is logged and retried at the next hourly run; after the week ends it is no longer due.

### Remote functions (`src/lib/remote/ai.remote.ts`)

| Function                        | Kind    | Notes                                              |
| ------------------------------- | ------- | -------------------------------------------------- |
| `getAiStatus()`                 | query   | `{ configured, enabled, remaining, limit }`        |
| `getInsight({ kind, subject })` | query   |                                                    |
| `listWeeklySummaries()`         | query   | newest first, at most 52                           |
| `generateInsight({ kind, subject })` | command | refreshes `getInsight`, `getAiStatus` and the weekly list |
| `acceptSuggestion(id)`          | command | refreshes `getInsight` and the goal views          |
| `dismissSuggestion(id)`         | command |                                                    |
| `listChats()` / `getChat(id)` / `deleteChat(id)` | query / query / command |                     |
| `setAiEnabled(enabled)` / `deleteAiHistory()` | command |                                         |

Every function returns 404 when AI is not configured and 403 when it is turned off for the account (except `getAiStatus`, `setAiEnabled` and `deleteAiHistory`).

### Errors

| Situation                              | Response                                                                    |
| -------------------------------------- | --------------------------------------------------------------------------- |
| `AI_GATEWAY_API_KEY` empty             | AI UI not rendered; endpoints 404                                           |
| Turned off for the account             | AI UI hidden; endpoints 403                                                 |
| Daily limit reached                    | 429 "You've used today's AI requests — try again tomorrow"                  |
| Not enough data                        | 400 "Not enough data yet"                                                   |
| Gateway or model error, or 60 s timeout | Logged; request refunded; 502 "AI is unavailable right now"                 |

## Screens

All AI UI renders only when `getAiStatus()` reports `configured && enabled` (Account settings shows the switch whenever `configured`). Every string is added to `messages/en.json` and `messages/es.json`. Components use existing shadcn-svelte parts (Card, Button, Sheet, Badge, Switch, Skeleton, Dialog). Svelte code passes the Svelte MCP autofixer.

### Shared `AiInsightCard.svelte`

States: not written (description + action button), writing (skeleton, button disabled), done (headline, points with "low confidence" badges where marked, suggestions, "Written 2 h ago", Refresh in a menu), stale ("New data since this was written" next to Refresh), limit reached (message, button disabled), error (message + Try again), not enough data (message). Footer on every answer: "Written by AI from your data. Not medical advice."

### Coach page (`/dashboard/coach`)

- New side-menu and command-palette entry with a sparkles icon, shown only when AI is configured and enabled.
- Top: latest weekly summary card. **Write summary** writes the previous full week when it has no summary yet; otherwise it writes the current week so far (subject = this week's Monday). The Monday job later replaces that partial row with the full week, because the subject is the same.
- Below: earlier weeks, newest first, each expandable to its full text.
- Chat at `/dashboard/coach/chat/[id]` (and `/dashboard/coach/chat` for a new chat) using `Chat` from `@ai-sdk/svelte` with `DefaultChatTransport` and `prepareSendMessagesRequest` sending only the last message and the chat id.
  - Past chats in a left column on wide screens, a Sheet on phones; New chat and Delete per chat.
  - Streaming text in an `aria-live="polite"` region; tool calls shown as "Looked at: sleep, 1–31 May"; Stop button.
  - Four example questions on an empty chat.

### Overview

- A compact card with this week's summary headline linking to Coach.
- The sleep section gets an **Explain** `AiInsightCard` for the selected period (subject = period).

### Exercises

- In the selected exercise's view, an `AiInsightCard` with **Explain progress** (subject = exercise title), showing `nextSession` when present.

### Today

- A **Suggest goals** button beside Manage goals. Suggestions show name, unit, target and reason with **Accept** and **Ignore**; accepted and ignored ones disappear.

### Account

- "AI features" section: on/off switch, privacy note ("Summaries of your sleep, training, health and goal data are sent to Vercel AI Gateway and Anthropic. Nothing is sent while AI is off."), requests left today, and **Delete AI history** behind a confirmation dialog.

## Testing

- **Jobs:** pg-boss starts when only AI is configured, and Google Health queues are not created without Google Health config.
- **PGlite:** digests (including empty data), fingerprint stability, usage limit under concurrent consumption and refund, settings defaults, weekly due logic across time zones and the Monday boundary, insight upsert and staleness, suggestion accept/dismiss idempotency, chat ownership and history loading, history deletion.
- **Fake model** (`MockLanguageModelV4` from `ai/test`): structured insight generation, invalid goal suggestions dropped, refund on model error, chat tool calls returning digests, messages saved on finish.
- **Components:** `AiInsightCard` states, Account switch, Today suggestions accept/ignore, Coach nav visibility.
- `bun run check`, `bun run lint`, `bun run test:unit --run` and `bunx drizzle-kit check` pass.

## Privacy

- The README's AI section is rewritten to list exactly what is sent: digests of sleep, training, health and goal data, exercise and goal names, sleep note texts and chat messages. Nothing is sent while AI is off or unconfigured.
- Turning AI off stops all requests and the weekly job for that account immediately; saved answers and chats remain until deleted with **Delete AI history** or account deletion.
