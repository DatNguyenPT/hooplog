# 0015: Training streaks count local calendar days and stay alive until today ends

Status: proposed (M1 slice 10, added after slice 7). Waiting for the owner's review.

**Context.** `CLAUDE.md` lists streaks as a business rule and the product context asks analytics to show consistency. A streak answers "how many days in a row have I trained?". Two things have to be decided for that to feel fair: what a "day" is, and when a streak counts as broken.

**Decision.**

- **A training day** is a day on which the player logged at least one made or missed shot, or at least one workout set, in a session that was not deleted. Uncertain shots, undone shots and deleted sets do not count. Opening a session without logging anything does not count either.
- **Days are the player's local calendar days**, as everywhere else in the app (ADR 0005, ADR 0006): a shot at 23:50 and a set at 00:10 are two days. Timestamps stay UTC in the database; the repository returns them and the day each one falls on is worked out in TypeScript with the training-plan date helpers, which step from midnight to midnight by calendar date, so the 23- and 25-hour days of a daylight-saving change are still one day each.
- **The current streak is alive until the end of today.** If the player trained yesterday but not yet today, the streak still shows (for example "3-day streak, train today to keep it going"). It only drops to zero once a whole day has passed with nothing logged. Counting only up to yesterday until the player trains would show "0" every morning, which punishes the player for the time of day, not for skipping.
- **The best streak** is the longest run of training days in the last 400 days. The query reads only that window (and rounds each time down to the quarter hour, which never moves a time across a local midnight, since every time zone in use is a whole number of quarter hours from UTC), so it stays small however long the app is used. A run older than 400 days is not remembered; that is a product choice that lives in one constant (`STREAK_LOOKBACK_DAYS`).
- **This week** uses the same Monday-to-Sunday week as the Progress screen and counts the training days from Monday up to today. The strip on Home shows the last 7 days ending today, so it can reach into last week.
- Home shows a Training streak card; with nothing logged it shows only an encouraging line, not a row of zeros. The strip of dots is one accessibility element with a spoken summary ("Last 7 days: trained on 3 days, Mon, Tue, Today"), and a filled dot carries a tick as well as colour. The Progress screen adds the current and best streak to its personal bests.
- Nothing is stored: no table, no migration. Editing or deleting a log corrects the streak.

**Trade-offs.** Deriving from logs is always correct and needs no bookkeeping, at the cost of reading up to 400 days of rounded times each time Home opens (at most a few rows per training day in practice). Changing time zone can move a log to another day, so a streak can grow or shrink by a day after travel; stored logs are not rewritten (as in ADR 0005). A "rest day" in the training plan does not protect a streak; if players ask for that, plan-aware streaks can be added later without changing the data.
