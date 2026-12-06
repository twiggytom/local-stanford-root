# PLAN.md: Make Stanford Root fully local and single-user

Read `CLAUDE.md` first for the ground rules. Do one stage per session. Start each stage
in plan mode: investigate, propose the exact changes, and wait for approval before
editing. Check items off (`- [x]`) as they're completed.

---

## Stage 0: Inventory (no code changes)

- [ ] Find every Supabase touchpoint: `grep -rn "supabase\|\.from(\|\.rpc(" src scripts`.
      Known tables: `courses`, `evaluations`, `course_class_years`, `comment_sentiment`,
      `user_schedules`, `user_schedule_history`, `analytics_events`, `app_feedback`; RPC
      `comment_sentiment_for`.
- [ ] For each touchpoint, classify it as **port to files**, **remove/disable**, or
      **already covered by the JSON dump**, and add the list to the bottom of this file
      under "Inventory".
- [ ] Note which tests in `tests/` depend on Supabase.

**Done when:** the Inventory section lists every touchpoint with a decision.

---

## Stage 1: Run with no database at all

- [ ] Make `src/lib/supabase.ts` and `src/lib/supabase-admin.ts` stop throwing when env
      vars are missing. Prefer removing their callers over keeping a stub client.
- [ ] Point every runtime `courses` table read at the JSON dump (via the existing catalog
      loader, see `src/lib/catalog-dump.ts` and `src/lib/catalog-paths.ts`):
  - [ ] `src/app/api/courses/route.ts`
  - [ ] `src/app/api/courses/batch/route.ts`
  - [ ] `src/app/api/courses/[courseId]/route.ts` (the "missing from the dump" fallback
        should just return 404)
  - [ ] `src/lib/departments.ts`
- [ ] Remove or no-op the multi-user features:
  - [ ] Sign-in UI and Stanford-login gating (`src/lib/stanford-auth.ts`, middleware).
        Evaluations should be visible without login.
  - [ ] Schedule cloud sync (`src/lib/schedule-sync.ts`). Keep the localStorage store and
        ICS export.
  - [ ] Analytics (`/api/track`, `analytics_events`) and the feedback form (`app_feedback`).
  - [ ] MCP server (`src/lib/mcp/`) and its route.
  - [ ] The shutdown banner (`src/components/shutdown-banner.tsx`).
- [ ] Delete `.env.local`'s placeholder values and confirm the app still starts.

**Done when:** with no `.env.local`, `npm run dev` serves `/`, a course page, a department
page, an instructor page (evaluations may be empty), and `/schedule` with no errors in the
server log or browser console, and typecheck, lint, and tests pass.

---

## Stage 2: One-command catalog refresh (`npm run refresh`)

Goal: the user runs `npm run refresh` whenever a new quarter's or year's schedule is
posted, and the local catalog updates. No automation, no GitHub Action.

- [ ] Make `scripts/scrape-sections.mjs` stop requiring Supabase env vars when `--out` is
      used (and for `--prior-years`, if that path doesn't need the DB; verify).
- [ ] Write `scripts/local-refresh.mjs` that:
  1. runs the section scrape with `--with-explorecourses --out <tmp file>` (pass through an
     optional `--academic-year YYYYYYYY`)
  2. merges the new rows with the current `data/catalog/full.json`, carrying over every
     field the scraper doesn't produce (ratings, hours, quality, rating breakdowns, titles,
     cross-listings, anything else in `SCRAPED_FIELDS`' complement in
     `scripts/catalog-rows.mjs`). Once stage 3 exists, ratings come from local evaluations
     instead.
  3. computes "is new" from local evaluation history if available; otherwise preserve the
     existing value
  4. writes `full.json`, `light.json`, and `public/catalog/instructors.json` using the same
     shaping logic as `dump-catalog.mjs` (extract and reuse it; don't duplicate it)
  5. runs `--prior-years` and `scripts/scrape-syllabi.mjs --recent 4` (syllabi failure
     should warn, not abort)
  6. prints a summary: courses added, removed, and changed, and per-term section counts
- [ ] Safety: before writing, refuse to overwrite if the new course count drops by more
      than ~10% versus the current dump unless `--force` is passed (protects against a
      broken scrape).
- [ ] Add `"refresh": "node scripts/local-refresh.mjs"` to `package.json`.
- [ ] Remove `.github/workflows/refresh-courses.yml` (it needs Supabase secrets and
      auto-pushes).
- [ ] Add a test that the merge step preserves ratings for unchanged courses (see
      `tests/dump-catalog-scraped.test.ts` for the existing pattern).

**Done when:** `npm run refresh` completes, the summary looks sane, `git diff --stat
data/catalog` shows a plausible change, and a course's hours/quality are unchanged after a
refresh.

---

## Stage 3: Evaluations as local files

- [ ] Choose storage: one JSON file per course under `data/evals/` (e.g.
      `data/evals/CS106B.json` containing an array of rows with the `EVALUATION_COLUMNS`
      shape from `src/lib/evaluation-row.ts`). Add `data/evals/` to `.gitignore` **first**.
- [ ] Change `scripts/scrape-evaluations.mjs` so its insert/update steps write to those
      files instead of Supabase. Keep login, pacing, resume, and `--terms` / `--course` /
      `--dry-run` behavior. Make re-runs idempotent (merge by course + term + instructor).
- [ ] Port `--metrics-only` so it recomputes ratings (quality, quality_n, quality_pct,
      rating_breakdown, hours, cross_list_with) from local eval files into
      `data/catalog/*.json`, reusing `src/lib/quality-score.mjs`, `src/lib/eval-reports.mjs`,
      and the logic in `scripts/patch-local-dump.ts`.
- [ ] Point the readers at the files:
  - [ ] `src/app/api/evaluations/route.ts`
  - [ ] `src/app/api/instructors/[slug]/route.ts`
- [ ] Have `npm run refresh` take ratings from local evals when `data/evals/` exists.
- [ ] Add npm scripts `scrape:evals` and `evals:metrics`.
- [ ] **User step:** tell the user to run the scrape in their own terminal (it opens a
      browser for Stanford SSO + Duo), then run `npm run evals:metrics`.

**Done when:** after the user's scrape, a course page shows full evaluations (comments and
per-question charts), an instructor page lists that instructor's evaluations, and
`git status` shows nothing under `data/evals/`.

---

## Stage 4: Class-year charts (optional)

- [ ] Same treatment for `scripts/scrape-carta-class-years.mjs` → `data/class-years.json`
      (gitignored), and `src/app/api/class-years/route.ts` reads it.
- [ ] **User step:** run the Carta scrape (manual SSO; it's rate-limited and takes ~1 hour).

**Done when:** a course page shows the class-year breakdown.

---

## Stage 5: Comment sentiment

`scripts/label-comment-sentiment.mjs` uses a paid third-party API (TypeSafe Jev,
`TYPESAFE_API_KEY`).

- [ ] Default: hide sentiment UI and remove the `comment_sentiment_for` RPC call.
- [ ] Only if the user asks: port the script to read local evals and write
      `data/comment-sentiment.json` (gitignored).

**Done when:** no sentiment-related errors, and comments display normally.

---

## Stage 6: Cleanup and docs

- [ ] Remove now-dead code: Supabase clients and `@supabase/*` dependencies if nothing
      uses them, `supabase/` migrations, tests for removed features.
- [ ] Rewrite `README.md` for this fork: setup (`npm ci`, `npm run dev`), refreshing
      offerings (`npm run refresh`), refreshing evaluations (`npm run scrape:evals`, then
      `npm run evals:metrics`), what to commit, and how to roll back a bad refresh
      (`git checkout -- data/catalog`).
- [ ] Final check: fresh clone of the user's repo → `npm ci` → `npm run dev` works with no
      `.env.local`.

---

## When a scraper breaks later

Nobody maintains the upstream repo anymore. If Stanford changes Navigator,
ExploreCourses, EvaluationKit, or Carta, the scrapers will fail. Diagnose from the error
and the scraper's comments (they document past breakages, e.g. Navigator's Algolia index
closing to outside callers in October 2026), fix the fetch/parse layer only, and run
`--dry-run` or `--course <ID>` before a full run.

---

## Inventory

_(Filled in during Stage 0.)_
