# 0014: Optional shot zones

Status: proposed (M1 slice 8, added after slice 7). Waiting for the owner's review.

**Context.** The MVP scope in [PRODUCT_CONTEXT.md](../PRODUCT_CONTEXT.md) lists "tap Made/Missed, undo, optional shot zone", and the data model in [TECHNICAL_ARCHITECTURE.md](../TECHNICAL_ARCHITECTURE.md) already says a shot has an optional zone. Until now the `shot` table had no zone column, so a player could not see that they shoot 70% in the paint but 25% from the corner. The zone must stay optional: a quick session of "just shoot" should still be two buttons.

**Decision.**

- Six fixed zones: paint, free throw, mid-range, corner 3, wing 3 and top 3. They are listed close to the basket first, and that is the order everywhere in the app. Left and right are not told apart (a "left corner 3" is a corner 3) so the picker stays small; that can be split later if players ask. No court diagram: a row of named chips needs no drawing, no new dependency and reads well with a screen reader.
- Migration 6 adds `shot.zone`, a nullable text column with a CHECK that only allows the six names. Null means no zone was chosen, which is also what every shot logged before this slice gets. The list lives once in code (`SHOT_ZONES` in `src/features/shooting/domain/zones.ts`); the CHECK and the backup schema repeat it.
- On the shooting screen a row of radio chips sits above Made and Missed: "No zone" plus the six zones. "No zone" is chosen when the screen opens. The chosen zone stays for the next shots until the player picks another one, because players shoot in blocks from one spot. Undo removes the last shot as before and does not change the chosen zone. The row scrolls sideways, so it takes one line on a 320 dp screen and at large font sizes instead of pushing the big buttons down. Each chip is at least 48 dp, says its name to a screen reader and reports itself as selected.
- Stats per zone (made, missed, attempts, FG%) are a pure function, `summarizeByZone`. Uncertain shots are left out, as in every other stat. Only zones with attempts are listed, in the fixed order. Shots without a zone get their own "No zone" entry, but only when the same set of shots also has at least one zoned shot; with no zones at all there is nothing to break down and nothing is shown.
- The session screen shows a "By zone" row (live and in the summary) as soon as one shot has a zone. The Progress screen shows a "By zone" card for the period on screen, hidden when no shot in that period has a zone. As in [ADR 0006](0006-analytics-derived-from-logs.md), these figures are read from the logs each time (a new read-only query, `zonedShotsBetween`); nothing is stored.
- Backups ([ADR 0010](0010-backup-restore-delete-all.md)) carry the zone on every shot row, and the file format goes from 1 to 2. A format 2 file must have a `zone` on every shot (a name from the list or null); an unknown zone makes the file "damaged". Format 1 files, written before this slice, are still read: their shots get no zone. An older app refuses a format 2 file with "update the app", as ADR 0010 already says.

**Trade-offs.**

- Six zones without sides is a guess at what is useful and quick to tap. More zones would give finer stats but a longer row to scroll through between blocks.
- The zone is chosen before the shot, not after. That costs nothing when shooting in blocks, but a player who moves after every shot has to tap twice per shot (zone, then Made or Missed).
- The chosen zone lives on the screen only. Leaving the session screen and coming back starts again on "No zone". Remembering it would need storage for a small convenience; it can be added if players ask.
- Bumping the backup format means a phone that has not updated cannot read a backup from one that has. Adding the column as optional (format 1 with an optional key) was possible, but ADR 0010 uses strict schemas so a damaged file is caught; a missing zone in a new file would then look the same as an old file. A clear version is simpler to reason about.

**Consequences.** `addShot` takes an optional zone; `getSession` returns `shots` (result and zone) next to the existing `results`. Text goes through new `zones.*`, `session.zone*` and `progress.zonesTitle` translation keys. The cloud schema of [ADR 0009](0009-cloud-schema.md) (not applied yet) has no zone column; M4 sync must add `zone` to `public.shot` with the same CHECK before shots are uploaded. The AI camera (M2/M3) can fill the same column later if it learns to place shots.
