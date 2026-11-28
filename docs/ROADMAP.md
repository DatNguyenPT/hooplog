# HoopLog: Roadmap

Priorities set by the product owner: (1) usable training and workout MVP, (2) manual shooting with FG%, (3) separate AI feasibility POC, (4) AI integration only after the POC passes.

## About the estimates

Rough calendar estimates for a solo product owner working part-time (about 10-15 hours/week) with AI coding assistants, including testing and fixes. Confidence is low until Milestone 0 shows our real pace. Re-estimate at the end of M0. Ranges, not promises.

## Milestones

### M0 Foundation: 2-3 weeks

- Install Android Studio, create the Expo project (strict TS, Expo Router), lint/format, GitHub Actions CI.
- Development build running on the physical Android phone.
- SQLite setup, migrations, repository pattern, i18n, units helper, design tokens and base components (loading/error/empty states).
- ADRs: local-first data, stack, folder structure. Fill in `CLAUDE.md` commands.
- Git: rename `master` to `main`, first commit.
- **Exit:** "hello" screen reads/writes SQLite on the real phone; CI green; one domain function with tests.

### Footage collection (starts in week 1, runs in parallel): 2-4 weeks elapsed

Film shooting sessions per the protocol in [AI_CAMERA_POC.md](AI_CAMERA_POC.md). Costs no engineering time and removes the biggest POC blocker. Do not wait for M0.

### M1 MVP: 8-12 weeks

Build in vertical slices, each usable on its own:

1. Profile/settings + onboarding-lite (no sign-in) - 1 week
2. Manual shooting session: Made/Missed, undo, FG%, history - 2 weeks (build first: it is the core loop)
3. Exercise library + workout logging + history - 3 weeks
4. Training plans + weekly schedule - 2 weeks
5. Dashboard and analytics (FG% trend, consistency, volume) - 2 weeks
6. Data export/import, delete-all, polish, accessibility - 1-2 weeks. The owner added swipe-to-go-back and Supabase sign-up/sign-in (accounts only, no sync) to this slice on 2026-11-01 ([ADR 0008](decisions/0008-optional-accounts-supabase-auth.md)); the page the confirmation email lands on is [ADR 0011](decisions/0011-email-confirmation-page.md); the follow-up of 2026-11-02 (unconfirmed accounts cannot sign in, a page per Supabase link, password-checked account deletion) is [ADR 0012](decisions/0012-site-pages-and-account-deletion.md)

- **Exit:** MVP quality bar in PRODUCT_CONTEXT met; use it yourself for real training for at least 2 weeks.

**Left over from slice 6.** Written down on 2026-11-02, after PRs 6 and 7 were merged, so none of it is lost. Each line says where it is meant to land.

- Slice 7, approved by the owner on 2026-11-03 and built on the branch `m1-slice-7-account-recovery` ([ADR 0013](decisions/0013-password-recovery-by-emailed-code.md)): password recovery by an emailed code (a forgotten password used to block both sign-in and account deletion); change password in Settings, Account; a dedicated accessibility pass (contrast, small screens, large system fonts, TalkBack labels) and the fixes it turns up. Left out on purpose: changing the account's email, deleting through an email link, the server-side password check (before M4), the custom email sender and the contact address (M1.5). The accessibility pass (colours computed, code read; no phone yet) fixed: dark-mode Made and Missed button text (white was only 3.2:1 and 3.7:1, now dark), a visible outline on every text field (it was 1.1:1 to 1.4:1; the new `fieldBorder` colour is 3:1 or better in both themes), the untranslated loading label, fixed widths that could clip text at large fonts, and 44 dp tap areas in the workout session (now 48); `src/shared/ui/theme.test.ts` keeps every colour pair at WCAG AA. The owner still has to try small screens (does the keyboard cover a field on the sign-in, reset or change-password form?), large fonts and TalkBack on the phone, and to edit the Reset Password email template in the Supabase dashboard (first check that the template can be edited, see ADR 0013).
- Slice 8, added after slice 7 and built on the branch `m1-slice-8-shot-zones` ([ADR 0014](decisions/0014-shot-zones.md)): the optional shot zone from the MVP scope. Six zones (paint, free throw, mid-range, corner 3, wing 3, top 3) picked from a row of chips above Made and Missed; the choice stays for the next shots; FG% per zone on the session screen and in a "By zone" card on Progress; backups carry the zone (file format 2, format 1 files still restore). To check on the phone (owner): the chip row at 320 dp and large fonts, TalkBack reading the chips as selected, and whether six zones without left and right are enough.
- Slice 9, added after slice 7 on the branch `m1-slice-9-rest-timer`: a rest timer in the workout session. It starts when a set is logged (60 s by default; 30, 60, 90 or 120 s, -15 s and +15 s within 15 s to 10 min; skip or close), counts from the clock so it stays right after the app was in the background, and buzzes and tells TalkBack once at the end. The chosen length was at first kept only until the app closed; slice 12 saves it in the profile. Not built: an alert while the app is in the background (it would need a notification library and an ADR).
- Slice 10, added after slice 7 on the branch `m1-slice-10-streaks` ([ADR 0015](decisions/0015-training-streaks.md)): training streaks and consistency, the "streaks" rule of `CLAUDE.md` and the consistency part of analytics. A Training streak card on Home shows the current streak ("3-day streak"), the best one, "N of 7 days this week" and a strip of the last 7 days with a spoken summary; the Progress screen shows the current and best streak with the personal bests. A day counts when a shot (made or missed) or a set is logged on it, in the phone's local time; a streak stays alive until the end of today. No new table: it is derived from the logs of the last 400 days.
- Slice 11, added after slice 7 on the branch `m1-slice-11-history`: session history and delete, the "history; edit/delete" of the MVP scope. A History screen ("See all" on Home) lists shooting sessions and workouts together, newest first and grouped by day, 30 at a time with Load more, filtered by All, Shooting or Workouts; each row shows made / attempts and FG%, or exercises and sets. A finished session opens on its summary, which can now delete it after a confirmation: the session and its shots or sets are soft-deleted in one transaction, so Home, History, Progress, streaks and backups leave it out. The open session cannot be deleted (End discards an empty one). No new table or migration.
- Slice 12, added after slice 10 on the branch `m1-slice-12-quick-log`: faster logging between sets, for a player in a hurry with one hand busy. Picking an exercise fills the set form from its most recent set (this workout's first, otherwise the last workout that had it) with a "Last set" or "Last time" line; a "Repeat" button logs a copy of the workout's latest set in one tap (TalkBack hears which exercise and values) and starts the rest timer like a normal log. The rest length is saved in the profile (migration 7, `profile.rest_seconds`; backups go to file format 3, and format 1 and 2 files still restore with no saved length), so it survives closing the app. Every screen that loads on focus now loads again when the app comes back to the foreground, so Home and Progress show the new day after a phone was left overnight. To check on the phone (owner): the Repeat button and the hint at 320 dp and large fonts, and that coming back to the app the next morning refreshes Home.
- Not built, M1.5 (before real players): a custom email sender, because Supabase's built-in one mails only the project team, about 2 an hour; a contact address for deletion requests made without the app (Google Play asks for one; the owner chooses it, none is invented); encrypting the stored login (it sits in unencrypted `expo-sqlite/localStorage`; `expo-secure-store` can replace it behind one adapter, with an ADR).
- Not built, M4 (sync): applying the five cloud-table migrations in `supabase/migrations/` (optionally with a `revoke` of the default `truncate, references, trigger` grants on `authenticated`); a password check inside the `delete-account` function itself, because the app's password re-entry only guards against stray taps ([ADR 0012](decisions/0012-site-pages-and-account-deletion.md)); deleting through a link in an email (`site/account-deleted/` is reserved for it; it needs a custom sender, an edited template, page code that handles the token and CORS on the function); cloud backup and sync, and moving guest data into an account.
- Not built, deferred: changing the account's email (with no cloud data yet, a player can delete the account and make a new one).
- Out of scope for now: social login, encrypted or scheduled backups, merge-style restore.
- To check on the phone or the live project (owner): the swipe-back flash fix (a hypothesis so far); the share sheet after Export backup; the edge swipe next to Android gesture navigation; the file picker with Drive and Files; Delete all data landing on Welcome; the whole account round trip (sign up, confirm on the new page, sign in, delete). `delete-account` was deployed on 2026-11-03 (version 1; only the login gate was checked, a call without a login answers 401), so the dashboard settings in [SUPABASE_AUTH_SETUP.md](SUPABASE_AUTH_SETUP.md) and this trip are what is left.
- Paperwork: ADRs 0008 to 0014 are still "proposed" and `CLAUDE.md` still says Supabase is not a dependency yet; the owner accepts them and updates that line after the checks above.

### M1.5 Android closed beta: 3-4 weeks

Google Play developer account ($25 one-time), privacy policy, store listing, data-safety form, internal then closed testing with a few real players, crash-free fixes. Google requires a minimum closed-test period with a minimum number of testers for new personal accounts; check current rules when we get here.

- **Exit:** beta feedback collected; decide what matters most next.

### M2 AI Camera POC: 4-6 weeks (parallel to M1 from about week 4 using offline video)

Runs outside the app first (offline analysis of recorded video), then on a real phone. Hard go/no-go gate on the provisional targets: at least 85% precision on automatically labeled Made/Missed and at least 90% recall on shot attempts, measured on held-out real footage. Full plan in [AI_CAMERA_POC.md](AI_CAMERA_POC.md).

- **Exit:** written report with the metrics, the speed/battery/heat numbers on the real phone, license decision, and a go / no-go / pivot recommendation.

### M3 AI Shot Tracking in the app: 6-10 weeks, only if M2 is "go"

Camera screen, on-device detector, Uncertain handling, correction UI, session review, analytics split by manual vs AI. Ships behind a feature flag in the beta.

### M4 Accounts and sync: 4-6 weeks

Sync, guest-to-account migration and the cloud tables with RLS (designed in [ADR 0009](decisions/0009-cloud-schema.md)). Sign-up, sign-in and account deletion moved into M1 slice 6; before sync starts, the `delete-account` function must check the password (or a very recent sign-in) itself, not only the app ([ADR 0012](decisions/0012-site-pages-and-account-deletion.md)). Can move earlier or later depending on beta feedback (for example if users lose data).

### M5 Expansion and iOS: open-ended

Apple Developer account ($99/year), iOS build and testing, Vietnamese, recommendations, advanced analytics, premium split. Public launch decision.

## Dependencies and sequencing

- M0 gates everything. Footage collection and M2 offline analysis do not depend on app code.
- M3 depends on M1 (shot table, shooting screens) and a passing M2.
- M4 and M5 depend on beta feedback.

## Roadmap changes from the original proposal

- Supabase moved from foundation to M4 (guest-first, zero cost). Its sign-up and sign-in part was pulled into M1 slice 6 on 2026-11-01; sync stays in M4.
- Footage collection starts immediately; AI POC can start before MVP is finished.
- Android closed beta added as an explicit milestone.
- Data export added to the MVP because local-only data can be lost.
