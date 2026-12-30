# `reflect`: "Reflect with Moodbow" (M9, decision 103)

One server path for app and web: the Supabase edge function `reflect`, called with the **user's JWT** (`functions.invoke`). The client never talks to Anthropic, never holds a key and never sends entry text; the server reads the entry by id as that user. Behaviour and prompt: `specs/m9-ai-reflections.md`. DB side: migration 006.

**Callers:** the app (`functions.invoke` with the user's session) and the web **server-side only** (a server action with the user's session). The function sends **no CORS headers**, so browsers can't call it directly; keep it that way.

## Request
`POST /functions/v1/reflect`
```json
{ "entry_id": "<uuid>", "client_key": "<uuid>" }
```
- `client_key`: a **new uuid per tap**, kept and **re-sent unchanged on any retry of that same tap**, until the tap resolves (success or a final error).
- **The client disables Reflect while a tap is in flight** (required).
- Server-side, two guards: (1) the same `client_key` → `in_progress` while running, a replay after; (2) **one reflection in flight per entry**: another started request for the same (user, entry) within 2 min → `in_progress`, whatever its key. So a retry, a double-tap, or two tabs/devices on the same entry never run the model twice or debit twice.

## 200
```json
{
  "reflection": { "id": "<uuid>", "entry_id": "<uuid>", "body": "…", "tier": "full", "created_at": "…" },
  "credits": { "balance": 691, "tier_now": "full" }
}
```
The same `client_key` after success → the **same** 200 (a replay; nothing runs, nothing is debited). If that reflection was replaced or deleted since, the replay is `not_found`.

## Errors: `{ "error": "<code>" }`
| HTTP | code | When | Client |
|---|---|---|---|
| 400 | `invalid_value` | Bad body (not uuids) | reflectError |
| 401 | `not_authenticated` | No/expired JWT | the usual session handling |
| 403 | `ai_disabled` | The global switch is off | hide AI (get_me().ai_available) |
| 403 | `ai_consent_required` | No current AI consent, or AI off in settings | meAiOffHint |
| 404 | `not_found` | Entry missing / not the user's (indistinguishable) | reflectError |
| 409 | `in_progress` | The same client_key is still running, or another reflection of this entry is (another tab/device) | keep reflectLoading; **retry the same client_key** after ~2 s (up to ~30 s), then the 200 replays. Don't poll by entry_id (that could show the old reflection). |
| 429 | `rate_limited` | Over the per-user limit (5/min, 60/h; app_config) | errRateLimited |
| 429 | `daily_limit` | Lite allowance used up today | dailyLimit |
| 503 | `ai_budget_exhausted` | The org monthly cap (users never see "budget") | reflectError |
| 502 | `reflect_failed` | Model refusal, `max_tokens`, empty reply, upstream error/timeout, a reply not in the entry's script after one full-model retry (`language_mismatch`, decision 153) | reflectError ("…Your entry is saved.") |

Network failure / no response → errOffline. Retry with the **same** client_key (safe).

## Reads, deletes, credits
- Read: `select` on `ai_reflections` where `entry_id = …` (RLS: own rows; at most one per entry).
- Delete (reflectDelete): an RLS `delete` on `ai_reflections` by `id` (policy + grant since 003). No RPC.
- Credits screen: `get_my_credits()`.
- Gate: `get_me().ai_available` **and** a current `ai` consent **and** `settings.ai_enabled`; otherwise no Reflect button.

## Me → AI
- On: `record_consents([{kind: "ai", version: <current>, granted: true}])`, then `update_settings(p_ai_enabled => true)`.
- Off: `update_settings(p_ai_enabled => false)`, then `record_consents([{kind: "ai", version: <current>, granted: false}])` (a recorded withdrawal).
- Tone / focus: `update_settings(p_tone, p_focus_areas)`.

## Server steps (for review)
1. Verify the JWT → `uid`. Validate the body.
2. `ai_begin_request(uid, 'reflection', client_key, entry_id)` (after confirming the entry is the user's). A replay (`replay: true`): if `succeeded`, return the stored reflection (by `request_id`); if `failed`, return `reflect_failed`.
3. Read the entry (`id`, `uid`) plus the last 7 days of check-ins (numbers only), tone, focus and locale.
4. Call the model (`ai_models[tier]`; spec settings). **Whatever happens after a billed call, the request is closed**:
   - success → `ai_complete_reflection(...)`, which prices by `response.model` (incl. thinking in output_tokens, and cache read/write), debits and replaces the entry's reflection in one transaction;
   - refusal / max_tokens / language_mismatch / error → `ai_finish_request(..., 'failed', <code>)` with the real usage if any (logged, never debited). A reply discarded for the language retry goes as `p_discarded` {model, input, output, cache_read, cache_write}: a cost (caps, spend), never debited (decision 155, migration 008).
   - An attempt that declined (#299): with the server-side fallback, `usage.iterations` has one entry per attempt and the top-level usage covers only the last. Every earlier entry goes in `p_discarded` too, priced by its own model (no model named: the first is the requested model's, a later one `_fallback`). Like the discarded reply, it counts toward the budget and the user's daily cost cap and is never debited (UX, 25 Nov). One cost goes as an object, more as a list of at most 10 (migration 046's limit; past it, the 10th entry merges the rest, priced as `_fallback`, so a reply is never lost to the accounting).
5. Close the request in a `finally`: any path that doesn't reach complete/finish (a thrown error, a timeout) calls `ai_finish_request(..., 'failed', 'internal_error')`. If the function itself dies, the next begin of that user reaps its started rows older than 5 min as failed `abandoned`.
6. Never log, store in ai_requests or send to Sentry any prompt, entry or reply text.

## Prices and models
`ai_models` and `model_prices` are config rows seeded by migration 006. **Changing a price or a model takes its own reviewed migration** (never a hand edit in the dashboard), with UX's OK like any migration.

## AI plans (migration 047; specs/ai-plans.md v1)
A client that supports the weekly pools sends **`"plans": 1`** (an integer of 1 or more; anything else is `invalid_value`). Without it, everything above holds exactly: every 1.4.x app and the web until it opts in. The new rules apply only while `app_config.ai_plans.enabled` is true; with it off, a `plans` request also runs today's rules.
- **Begin** gets `p_plans` and `p_crisis` (whether the entry holds a direct phrase of the shared crisis list, `crisis-direct.json`, server-side; from 3.3 on a phrase that isn't direct changes nothing). A request without `plans` sends exactly today's parameters.
- **Pools:** Basic 7 a week on Haiku 5.5, Plus 21 on Sonnet 5.5 (or Haiku: Me → AI → Replies, `set_ai_reply_model`), per the person's local Monday. Then credits at the planned model's price, in thousandths with a carry, never below zero. A crisis entry is never counted, debited or capped (Haiku past the daily cap).
- **The language retry** runs on `ai_models.plus` (Sonnet) for a plan request; a credits payer is still debited at the planned model's price.
- **200:** as above, plus `"plan"`: `{plan, reply_model, pool: {total, used, left, week_start, refills_on}, credits: {balance}, estimate: {credits}}` (also on a replay of a plan request; a replayed legacy request answers as today).
- **New codes (plan requests only):**

| HTTP | code | When | Client |
|---|---|---|---|
| 429 | `pool_empty` | This week's reflections used and no credits | the "out" sheet (spec §4) |
| 409 | `nothing_new` | Reflect again with the prompt's inputs unchanged (`_reflect_input_sha`) | refresh quietly, hide Reflect again |

- **Reads:** `get_my_ai_plan()` (`{"enabled": false}` while the switch is off), `reflect_again_allowed(entry_id)`.

## Reflect on my answer (migration 072; plans/reflect-answer-2.2-spec.md v4)
A plans client may add **`"about": "answer"`** (only with `plans`; any other value, or `about` without `plans`, is `invalid_value`). It asks for one reflection on the person's answer to their reflection's question: one such round per entry, ever, on the person's usual allowance (plans on: the pool or credits; plans off: the daily limit). The reply replaces the reflection, like Reflect again.
- **Crisis first:** the shared matcher runs before anything else. A crisis entry (one with a direct phrase) takes today's crisis path whatever `about` says: no answer check, no `p_about`, no extra block, and the round stays unused.
- **The answer check (server-side, before begin):** the stored reflection's last question, in curly quotes, alone on a line of the entry (the last such line), followed by at least 3 letters (`\p{L}`). The cases are `supabase/contracts/reflect-answer-cases.json`; the app runs the same table. A retry of a request that already ran (same `client_key`) skips the check and replays as today.
- **Begin** gets `p_about: 'answer'`; a request without `about` sends exactly the parameters above. Begin refuses `answer_used` under its lock when the entry's round was used (a succeeded round) or one is still started.
- **The model** gets the usual system prompt and user turn, then the earlier reflection (escaped, up to 2,000 characters, in `<earlier_reflection>`) and the answer rule (`answer.ts`).
- **Finish** records the round only on success; a failed round can be asked again.
- **New codes:**

| HTTP | code | When | Client |
|---|---|---|---|
| 409 | `no_answer` | No saved answer to the reflection's question (or no reflection) | "Save an answer to the question first." |
| 409 | `answer_used` | The entry's answer round was used, or one is running | "This entry already has a reflection on your answer."; show Reflect again |

- **Read:** `reflect_answer_allowed(entry_id)`.
