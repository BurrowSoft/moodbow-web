# Server error codes (app + web contract)

Every RPC raises `RAISE EXCEPTION '<code>'`; clients get the code as the error message (`PostgrestException.message` in Dart, `error.message` in supabase-js). **Both clients map every code below to a string in every shipped language before the server starts raising it** (team-process.md §4). Unknown codes fall back to the generic "Something went wrong" string. Codes never change meaning; a new situation gets a new code.

## Client-facing (authenticated / anon RPCs)

| Code | Raised by | Meaning | Suggested UI |
|---|---|---|---|
| `not_authenticated` | every signed-in RPC, `my_year` (083) included | No session | Send to Sign in |
| `consent_required` | `upsert_check_in`, `check_in_add`, `check_in_change` (093), `save_entry`, `complete_onboarding`, `year_goal_*` except delete (083) | Privacy, terms, 18+ or health-data consent missing | Route to Consent |
| `date_in_future` | `upsert_check_in`, `save_entry` | Date after the user's local today (profile time zone) | "You can't log a day that hasn't happened yet" |
| `date_in_future` | `year_goal_step` (083), `check_in_add` (093) | Later than the user's local tomorrow (profile time zone) | Nothing: it waits on the phone until that day |
| `check_ins_too_many` | `check_in_add` (093) | The day has 48 check-ins already; one of those sent again is fine | The app stops offering another one at 24, so only phones that waited can meet it: that check-in is put aside with the usual "not sent" mark, the others behind it go on |
| `invalid_value` | `upsert_check_in`, `save_entry`, `update_settings`, `ai_begin_request`, `credit_purchase`, `ai_finish_request`, `year_goal_add`, `year_goal_change`, `year_goal_step` (083), `activity_save`, `activities_use`, `activity_days`, `activity_delete` (090), `activity_goal_set` (095), `check_in_add`, `check_in_change`, `check_in_remove` (093) | Out-of-range or malformed argument (a client bug) | Generic error |
| `entry_empty` | `save_entry` | Body blank after trimming | Disable Save |
| `entry_too_long` | `save_entry` | Body over 20,000 characters | `entryTooLong` |
| `stale_write` | `upsert_check_in`, `save_entry`, `check_in_change` (093: another version of this one check-in, or another sleep, exercise or stress than the person saw) | `p_expected_updated_at` no longer matches (edited on another device), or a new client id raced | Reload the item, keep the user's text, ask to retry |
| `check_in_exists` | `upsert_check_in(p_insert_only => true)` (012) | The day already has a check-in (saved elsewhere while this card didn't know the server state) | Show both versions: Keep mine / Use the other one (decision 209, r1 "Check-in conflict") |
| `not_found` | `check_in_change` (093), `delete_check_in`, `save_entry`, `delete_entry`, `update_profile`, `update_settings`, `ai_finish_request`, `year_goal_*` (083), `activity_save` (090), `activity_goal_set` (095) | Missing, or another user's row (indistinguishable on purpose) | Refresh the list (after `year_goal_delete`: it's done) |
| `invalid_locale` | `update_profile` | Not in `supported_locales` (en, fr, es, pt, de, it, th since 015) | Generic error |
| `invalid_time_zone` | `update_profile` | Not an IANA zone Postgres knows | Generic error |
| `invalid_country` | `update_profile` | Not ISO 3166-1 alpha-2 (`''` clears) | Generic error |
| `ai_consent_required` | `update_settings(p_ai_enabled => true)`, `ai_begin_request` | No current AI consent, or AI switched off | Offer the AI consent |
| `invalid_consent` | `record_consents` | Not a non-empty array of `{kind, version, granted}` | Generic error |
| `unknown_version` | `record_consents` | `(kind, version)` not in `policy_versions` | Update the app |
| `plus_required` | `letter_save` (032), `picture_reserve` (035), `letter_picture_reserve` (082) | No Moodbow Plus (no lapse grace for an entry's pictures; the letter saved in its own grace may get its pictures) | Open the Plus screen |
| `plus_required` | `year_goal_add` (083) | Three open goals for that year already, and no Moodbow Plus | The goals page's own line; the words typed stay |
| `plus_required` | `activity_save` (090) | Five of their own activities are shown already, and no Moodbow Plus; a hidden one shown again asks too. Never for a ready-made one, never for a day's word | `actOwnLimit` with `actOwnLimit2`; the word itself can still be picked for the day |
| `plus_required` | `activity_goal_set` (095) | Three weekly goals on shown activities already, and no Moodbow Plus. Never for another number, never when a hidden activity comes back with its goal | The form's own line; the activity is saved without the goal |
| `limit_reached` | `toolbox_add` (025), `safety_plan_add_person` (026), `routine_item_add` (038), `share_create` (040) | The list is full | Hide add; generic error if raced |
| `limit_reached` | `year_goal_add` (083) | Ten open goals for that year already, or 100 of that year in all | The goals page's own line; the words typed stay |
| `limit_reached` | `activity_save` (090) | 200 activities in all, hidden and ready-made ones included | Generic error; `activities_use` leaves the row out without an error |
| `limit_reached` | `activity_goal_set` (095) | 50 weekly goals, hidden activities' included | Generic error |
| `duplicate` | `activity_save` (090) | Another activity of theirs has this word, whatever its capitals | The page's own line; the word typed stays |
| `name_in_use` | `activity_save` (090) | A day has this word, so only its capitals may change | Not offered by the app; generic error if raced |
| `invalid_value` | `activity_delete` (090) | The word is a ready-made activity's, which can only be hidden; no day changes. A ready-made word that has no row can't be told from an own one here, so the app never offers deleting for a ready-made word in any of its languages | Not offered by the app |
| `groups_too_many` | `activity_save` (090) | Ten groups of their own have something shown in them already | The page's own line |
| `consent_required`, `invalid_value` | `own_mood_save`, `own_mood_change` (094) | As above; `invalid_value` also for another level than the mood has, and for one of the five in `own_mood_save` | Generic error |
| `not_found` | `own_mood_save` (094) | No such mood, and no level to make it with (deleted elsewhere) | Read the list again |
| `duplicate` | `own_mood_save`, `own_mood_change` (094) | Another own mood or changed level of theirs has this name, whatever its capitals. The app also compares with the five names as it shows them; the server doesn't know those | `moodTaken`; the name typed stays |
| `plus_required` | `own_mood_save` (094) | Three of their own moods are shown already, and no Moodbow Plus; a hidden one shown again asks too. Never for one of the five, never for a check-in | `moodOwnLimit`, on a hard day `moodLimitQuiet`; never while checking in |
| `limit_reached` | `own_mood_save` (094) | 50 own moods in all, the hidden ones too | `moodsFull` |
| `feature_off` | `year_goal_add` (083) | The server's switch for it is off | Generic error; the next read hides the page |
| `not_a_moment` | `picture_reserve` (035 only; gone since 081) | Pictures were added only to a starred moment | The picture didn't upload, nothing to try again |
| `picture_limit` | `picture_reserve` (035), `letter_picture_reserve` (082); `picture_confirm` too since 091 | The entry (starred or not) already has 9 pictures (3 before 091), or the letter 3; pending ones count, an entry's for 10 minutes. From `picture_confirm`: nine others were confirmed first, this one stays out | Hide add; generic error if raced |
| `picture_quota` | `picture_reserve`, `picture_confirm` (035), `letter_picture_reserve`, `letter_picture_confirm` (082) | This UTC month's picture bytes, entries' and letters' together, would pass the allowance (no refund on delete) | "You've added this month's pictures. More next month."; for a letter: `letterPicturesQuota` |
| `letter_closed` | `letter_picture_reserve` (082) | The letter takes no more pictures: it's been opened, or it was saved an hour ago or more | `letterPicturesLeft`, with "Leave it out" only |
| `not_uploaded` | `picture_confirm` (035), `letter_picture_confirm` (082) | One of the two files isn't in the bucket | Upload both again under the same reservation, then confirm again |

The `year_goal_*` functions and `my_year` are the app's alone so far: the website has no goals, so it maps none of theirs.

## `bo`
The function's own codes are in `bo.md`.

## Server-only (edge functions / webhooks, service_role)

| Code / status | Raised by | Meaning |
|---|---|---|
| `ai_disabled` | `ai_begin_request` | Global AI switch off (`app_config.ai_enabled_global`) |
| `ai_budget_exhausted` | `ai_begin_request` | Org monthly real-cost budget reached |
| `daily_limit` | `ai_begin_request` | No credits and today's Lite cap (`lite_daily_cap_usd`) reached; the client shows "come back tomorrow" |
| `already_finished` | `ai_finish_request` | The request row was already closed |
| `unknown_model` | `ai_finish_request` | No price in `app_config.model_prices` for the model |
| `credit_purchase` → `{status}` | `credited` / `duplicate` / `no_user` | Never raises for retries or deleted users (webhook gets a 200) |
| `credit_refund(p_external_ref)` → `{status}` | `refunded` / `duplicate` / `not_found` | Refunds the purchase's own credits (decision 29); idempotent on `'refund:' \|\| external_ref` |
| `config_invalid` | `ai_finish_request`; the starter grant (logged, signup unaffected) | `markup` or `credits_per_usd` missing or ≤ 0: fails closed, never a free full model |

The edge function turns `ai_disabled`, `ai_budget_exhausted`, `daily_limit` and `ai_consent_required` into its own JSON error body `{ "code": "<code>" }` for the clients (`FunctionException.details` in Dart).
