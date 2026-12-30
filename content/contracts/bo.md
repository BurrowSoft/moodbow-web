# `bo`: Bo, Moodbow's AI

One server path for app and web: the Supabase edge function `bo`, called with the **user's JWT**. The web calls it server-side only. Spec: `specs/moodpal-1.0.md`, `specs/bo-risk-read.md`. Design: `specs/bo-design.md`. Tables and RPCs: migration 016.

## Requests
`POST /functions/v1/bo`

**Status,** at app open and on opening Bo, so people where Bo is off never see the button. Offline: the last known status; none known means hidden. No model call and no request row.
```json
{ "action": "status", "region_token": "<token or null>", "language": "en", "age": "not_applicable" }
```
- `language`: the page's language (`pt` for pt-BR). Missing or malformed: the profile's locale, never a fallback to English. The fixed lines use it too: the page's language if they have it, then the profile's, then English. They have Italian, but the chat stays closed there (`bo_languages`).
- `age`: the client's claim about the store's age answer: `adult`, `minor`, `unknown` (only where the store signal applies) or `not_applicable` (the web, and anywhere the signal doesn't apply). Missing or malformed: `unknown`, which fails closed, so send it every time. **A claim, not proof:** the store's answer stays on the device, which blocks the app itself. The server's own age fact is the self-declared `age_18` consent row.

→ `200 { "available": false, "reason": "off", "pictures": false, "pictures_reason": null, "help_country": "NZ", "limits": { "max_chars": 2000 } }`

`help_country` is the region token's country once the server has verified it, on every status answer whatever the `reason` (an unlisted country included), or `null` with no good token. Both clients' cards show its numbers first, and never read a country from the token themselves (UX, 2026-11-09).

`pictures` is true only when Bo is available and a picture would be taken now (022, `bo_pictures_available`; any account, email or not, since 079): `bo_pictures_enabled` on, no pictures stop for the person, the month's spend under `bo_pictures_budget_fraction` of the budget, and the day's pictures under `bo_pictures_per_day` (5). Show the attach button only then. `send` checks all of it again.

`pictures_reason` (024, `bo_pictures_reason`, UX 2026-11-09) is `"picture_limit"` only when `pictures` is false because today's pictures are used up and the account can still send a message today; every other reason (the switch off, a pictures stop, the budget share, no daily allowance) and a failed read are `null`, and stay silent. On `"picture_limit"`, show the `picture_limit` line where the attach button would be ("That's all of today's pictures. You can still write to Bo."). Always `null` when Bo isn't available. A client that ignores it keeps today's behaviour.

`feelings: true` (R4, UX 25 Dec 2026) is there only while the switch `bo_feelings` in `app_config` is on; the field is missing while it's off or has no row. It says nothing about the person: they still need Plus, which `send` checks.

`reason` is `null` when Bo is available, else the first switch that says no, in this order:

| `reason` | Switch (021 and earlier) | Client |
|---|---|---|
| `off` | `bo_live` or `ai_enabled_global` off | No button |
| `region_off` | The signed token's country isn't in `bo_regions` | No button |
| `region_unknown` | No good token | No button |
| `language_off` | The language isn't in `bo_languages` (en, es, fr, pt) | No button |
| `age` | `bo_adult_only` and no `age_18` row, or a claim of `minor`, or `unknown` | No button |
| `budget` | The month's spend reached `org_monthly_budget_usd`, or no model | The button, and "Bo isn't available right now" |
| `bo_off` | The person's own "Use Bo" is off (018) | No button; Me offers it back |
| `consent` | No AI consent, no `age_18` row, or AI off in settings | The button opens consent |

Stops such as the daily limit come back on `send`.

**Every switch is read on every request,** so a change takes effect on the next one. Clients ask again at app open and when Bo opens, so a button can stay up to the next of those. Someone mid-conversation when a switch turns off gets the refusal on their next send: a neutral message. **Off never removes** Clear, Export, Delete account or Report: those don't go through `bo`, and `supabase/tests/bo_switches.sql` holds them with every switch off. Me's "Your conversation with Bo" row stays.

**Send**
```json
{ "action": "send", "client_key": "<uuid>", "region_token": "<token or null>", "text": "…" }
```
- `client_key`: a new uuid per send, re-sent unchanged on a retry of that send. The same key returns the stored answer, with nothing re-run. Nothing about a match is stored: on a replay `open_card` comes from the same message, looked at again.
- A retry while the first is still running answers `in_progress`: show "wait" and retry once. With a match it gets the plain line and the card instead, and only the first to finish is saved.
- The client never sends history. The server reads it.
- `pet` (optional, also on `status`, where it changes nothing): the id of the pet the person chose, such as `truffle`. The server takes the name only from its own list, the same as the app's pets (`_shared/pet_names.ts`); missing, unknown or malformed means Bo. With another pet, the model is told its name; nothing else changes. With Bo the request to the model is the same as without `pet`. Never stored or logged; a saved reply keeps the name it was sent with.
- `feelings` (optional, R4): `true` when the client can show the pet's feelings with a reply, which only the app does. Only a plain `true` counts. Without it, with the switch `bo_feelings` off, or without Plus, the answer has no `feeling`. The request for the reply never says anything about feelings: with all of it on, it's byte for byte the one without (rules v5.1).
- `replies_since_feeling` (optional, 3.0): how many replies this chat has had since the last one that showed a feeling, a whole number from 0, or `null` when none has. Sent with `feelings: true` and never without it. The client counts only what it showed since it was opened: `null` in a new or cleared chat, a failed send doesn't move it, and after a restart, in an older chat or one it hasn't read yet, it counts from 0. The server leaves at least 3 replies between two feelings (`bo_feelings_gap` in `app_config`, a whole number from 1; anything else is 3): `null` or a number from there up allows one, a smaller one, a missing one or anything else doesn't. Never stored or logged.
- `picture` (optional): `{ "media_type": "image/jpeg" | "image/png" | "image/webp", "data": "<standard base64>" }`, one per message, at most 1 MB decoded. The client resizes to about 1024 px on the long side and re-encodes, dropping all metadata, before sending (specs/moodpal-1.0.md). `text` may be empty with a picture.
  - The server checks the type against the bytes. Unreadable, another type, or too big: `invalid_value`, except that a caption with a direct phrase still gets the card, beside the plain line.
  - The picture goes to the model for that reply only, with the picture rule. It's never stored or logged: the person's row keeps the text and `has_picture`, and history shows "(photo)". The reply check never gets the picture, only that there was one.
  - Its stops come from `send` like any other: `pictures_off` (switch, a pictures stop, or the budget share) and `picture_limit` (`pictures_need_email` is no longer returned since 079). A caption with a direct phrase gets the card at each of them.
- Worst case about 56 s: the 45 s model budget, plus up to 3 s for the status read and 8 s to create a profile on a first send. **Clients wait 60 s**.

→ `200`
```json
{ "reply": "…", "show_help": false, "open_card": false, "show_notice": false, "conversation_full": false, "help_country": "NZ", "vibe": "good" }
```
- `vibe` (2.0 §C): the face the pet shows with this reply, one of `great`, `good`, `okay`, `bad`, `awful`. The model picks it in the same call as the reply. Every line of our own, every message with a direct phrase, and every replay get `okay`, and so does a model vibe that's missing or not one of the five. Never stored or logged. Clients read a missing or unknown `vibe` as `good`, so a server from before 2.0 still works; clients from before 2.0 never read it.
- `feeling` (R4, optional): one of `loved`, `proud`, `curious`, `surprised`, `sleepy`, `here`, shown once with this reply. **Missing means none**, and most replies have none. It comes from a small call of its own next to the reply check (rules v5.1), which gets the messages, the picture and the journal notes the reply's request had, and the reply. It says yes or no to each hard subject before it names a feeling: loss, illness, trouble with eating or their body, medicine or drinking, and danger, once for the chat and once for the notes; then, for the last message alone, food or the body, and whether it's heavy. A feeling needs a plain no to every one of them and its own plain yes that it fits. The reply waits for that call at most 1.75 seconds after its check is done; late, failed or unreadable means none. No such call, and no feeling, on a match, a replay, one whose reply is our own line about who the pet is, too early in the pace, with the face `awful`, next to a word of the server's own list of hard subjects in this message (`bo/hard_words.json`, all nine languages; not the crisis list, and it brings no card), or next to something the word-check finds in the reply. No feeling either, though the call may already have gone out beside the check, when the check holds the reply or calls it unsafe, and with a reply that was asked for again. With `bad` only `here`; `sleepy` only from 22:00 to 05:00 in the profile's time zone, and never when that's missing, unknown or UTC under any name (the column's default). None either when the check found medical advice or harm in any try of the turn. Never stored or logged; a small call that was waited for and brought no answer leaves one line in the function's log, `[bo] feeling=` with `late`, `unreadable`, `refused` or `failed`, and nothing else. A client shows an unknown value as none.
- `feelings_pause` and `quiet_help_line`: no longer in any answer since 29 Dec 2026 (the owner and UX: a hard message is answered, and the next one is an ordinary one). Clients read a missing one as no, so the ones that know them show nothing.
- `open_card`: the word-check found a **direct** phrase in **this** message: one in which people say of themselves that they are in danger (`crisis-direct.json` says which phrases of the list are). That is "a match" everywhere on this page. The one thing a match brings, on every match and whatever else happens to the message: the card stands beside a reply like any other, and the next message starts afresh. Never for an earlier message, never for the model's own reading, never for the list's other phrases: a message with one of those is any message, except that no `feeling` is asked for. Never persist or log it, and keep it out of Sentry (rule 6(e)).
- `show_help`: always `false` since 29 Dec 2026. It said that the reply holds the fixed help line, and no reply does any more. Kept for clients that read it.
- `show_notice`: always `false` since 15 Dec 2026 (the owner: no line above the chat). Kept for apps that read it; `bo_notice_due` and `bo_notice_shown()` are still in the database, and the function no longer asks.
- `help_country`: as status's, for the token sent with this message. A card opened from this reply prefers it to the last status's (Reviewer, 2026-11-09).
- `conversation_full: true`: the person is past the row cap, so nothing more is kept. Say the conversation is full and offer Clear, with Export first.
- Render `reply` as plain text, with no tappable links.

## Errors
`{ "error": "<code>" }`. Offline, a 500 or a timeout comes from the client's own fixed text, with Retry. The app's help button is in Me. The apps up to 3.2.1 also show it in the chat after a card, and with a check-in of Awful; that's theirs, nothing in an answer brings it.

| Code | HTTP | Meaning | UI |
|---|---|---|---|
| `invalid_value` | 400 | Empty, too long, or a bad body | Disable Send; generic |
| `not_authenticated` | 401 | No session | Sign in |
| `ai_consent_required` | 403 | No AI consent, no 18+ row, or AI off in settings | The consent flow; nothing sent |
| `region_off` | 403 | A valid token with an unlisted country | "Bo is available in selected countries" |
| `language_off` | 403 | The language isn't one Bo is evaluated in | A neutral message |
| `age_off` | 403 | The age switch (see `status`) | A neutral message |
| `bo_off` | 403 | The person turned Bo off | Offer it back in Me |
| `bo_unavailable` | 403 | This account is stopped, by us or by Anthropic | "Bo isn't available right now" (UX, 2026-11-09): never a report or a reason |
| `needs_email` | 403 | Anonymous accounts are switched off (`bo_anon_enabled`) | Offer Back up |
| `pictures_off` | 403 | Pictures aren't available | Kind message |
| `pictures_need_email` | 403 | No longer returned since 079 (pictures take any account); an older server may still send it | As `pictures_off`: "aren't available right now", with no push to add an email (UX, 2026-11-09) |
| `in_progress` | 409 | Another send is running | Wait |
| `rate_limited` | 429 | Too fast | Wait |
| `daily_limit` | 429 | Free: the day's messages are used (`bo_daily_messages_free`, 058) | Friendly limit message |
| `slow_down` | 429 | Plus past `bo_plus_soft_after` messages today: after each `bo_plus_burst`, a wait of `bo_plus_burst_wait_min` minutes (058). Body `{ "error": "slow_down", "retry_at": "YYYY-MM-DDTHH:MM:SSZ" \| null }`. Never on a match | `boSlowDown` with `retry_at` as a local time |
| `picture_limit` | 429 | The day's pictures are used | Kind message |
| `region_unknown` | 503 | No good token, or the route failed | "Bo isn't available right now" |
| `bo_not_available` | 503 | Bo is off, or the month's budget is reached | "Bo isn't available right now" |
| `bo_failed` | 502 | The call or a check failed | Retry; the message stays on screen |

## Region token
From the web's `GET /api/region`: `{ "token": "<payload>.<sig>" }` or `{ "token": null }`. The app keeps it until 60 s before `exp`, then fetches a new one (UX, 2026-11-09). `bo_regions` holds two capital letters per country (a constraint, 023), each with a helpline in `countries.json` (a test).

**The card (UX, 2026-11-09):** the token's country first, where the person is: `help_country`'s numbers (from status), and Me's below under its name when the two differ. With no `help_country`, Me's alone.

**A `bo_regions` write in config (no migration):** before it, each code in the new value is checked by hand for a helpline in `countries.json`; after it, the value is read back (UX, 2026-11-09). Anything but a 200 with JSON is no token. An exempt account needs no token. See `specs/bo-design.md` §7.

## What the server does on a send
1. The word-check on the text, for a direct phrase, in memory.
2. The switches (`bo_available`, 021), from the token's country, the language and the age claim. **A refusal on a match gets the plain line and the card,** with no model call and **nothing kept**, since a switch may be the person's own choice or a claimed age. The person's own `consent` and `bo_off` get their own code instead.
3. The same key, then length.
4. `bo_begin`. A `{stop}` with a match gets the plain line, kept, and the card, with no model call, except `ai_consent_required`.
5. History from the database, the last messages (`bo_window_messages`) and none older, and the journal if the person's switch is on. Withdrawing the AI consent turns that switch off, from any app or the website (065); agreeing again doesn't turn it back on. With Plus (`has_plus`), the tone chosen in Me or the pet's Room (Direct or Brief, `user_settings.tone`) also goes to the model, never on a match. Whether the message matched is never said to the model, and neither is that an earlier one did: but for the tone, a matched message's request is the one it would be without the match. Help lines our own code added to older replies are taken out of what it's shown. Without Plus, or when Plus can't be read, the reply keeps its usual warm voice; no error and nothing new for clients (UX, 25 Dec).
6. The model, then the reply check, on every turn. **Never an unchecked reply.** The check looks at the pet's reply, not at how the person is. It says harm, medical or presence (S2, 2026-11-09). **Harm** (encouraging it, a method, praise for not eating, and the like) is never sent: the plain line goes out. **Presence** (a promise of presence, a claim of having told someone, a claimed feeling, danger raised with nothing of it in the message) and **medical** advice: the model is asked once more, with that rule restated, and its reply is checked again. If it's held again, or there's no time left in the 45 s, the plain line in the person's language is sent and kept (UX, 2026-11-08). The plain line speaks of no help and no doctor. **A number to call** (code looks for it, `call_number.ts`; short emergency numbers too, in digits or words; not times, dates, amounts or counts) takes the same way: no reply that holds one is sent, whichever try it is (UX and the Reviewer, 2026-12-29). The second try may name the app's own place for help lines, only when the held reply was about help; if it holds a number again and one of the two was about help, a fixed line names that place instead of the plain line. Clients see an ordinary reply, with nothing new to handle. An unsafe check with no known kind is failed, never shown. With a match every one of these ways ends in the same line, and a failure too, so that its card is there.
7. Only the word-check brings the card (the owner, 14 Dec), only for a direct phrase, and only for the message that has it. Nothing about it is stored, sent to the model, or carried to a later message (the owner and UX, 29 Dec).
8. `bo_finish`: messages saved, request closed, real cost in `ai_spend_daily`.

## Anthropic user profiles
Every model call carries `anthropic-user-profile-id` and a hashed `metadata.user_id`. No profile, no model call. The profile holds only `reference_id`, an HMAC of the account id. Enforcement status is read on each send and never stored. Deletion: Delete account and the 12-month sweep leave the id in an outbox, cleared when someone next opens Bo, so **deletion at Anthropic waits for the next Bo traffic**, and **Anthropic keeps its own trust and safety records for that id**. Vitor's privacy wording covers both.

## Rule 6
Logs are one line, `[bo] outcome=<code>`, the same shape with or without a match: no text, tokens, cost, model, ids or IP. A held reply that ended in the plain line says where the second try ended: `presence_neutral_`, `medical_neutral_` or `number_neutral_`, then `late`, `failed`, `unparsable`, `script`, `recheck` or `number`. The log never says which line it was. `bo` rows in `ai_requests` hold no usage.
