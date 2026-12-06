# PLAN.md: Make Stanford Root fully local and single-user

Read `CLAUDE.md` first for the ground rules. Do one stage per session. Start each stage
in plan mode: investigate, propose the exact changes, and wait for approval before
editing. Check items off (`- [x]`) as they're completed.

---

## Stage 0: Inventory (no code changes)

- [x] Find every Supabase touchpoint: `grep -rn "supabase\|\.from(\|\.rpc(" src scripts`.
      Known tables: `courses`, `evaluations`, `course_class_years`, `comment_sentiment`,
      `user_schedules`, `user_schedule_history`, `analytics_events`, `app_feedback`; RPC
      `comment_sentiment_for`.
- [x] For each touchpoint, classify it as **port to files**, **remove/disable**, or
      **already covered by the JSON dump**, and add the list to the bottom of this file
      under "Inventory".
- [x] Note which tests in `tests/` depend on Supabase.

**Done when:** the Inventory section lists every touchpoint with a decision.

---

## Stage 1: Run with no database at all

- [x] Make `src/lib/supabase.ts` and `src/lib/supabase-admin.ts` stop throwing when env
      vars are missing. Prefer removing their callers over keeping a stub client.
- [x] Point every runtime `courses` table read at the JSON dump (via the existing catalog
      loader, see `src/lib/catalog-dump.ts` and `src/lib/catalog-paths.ts`):
  - [x] `src/app/api/courses/route.ts`
  - [x] `src/app/api/courses/batch/route.ts`
  - [x] `src/app/api/courses/[courseId]/route.ts` (the "missing from the dump" fallback
        should just return 404)
  - [x] `src/lib/departments.ts`
- [x] Remove or no-op the multi-user features:
  - [x] Sign-in UI and Stanford-login gating (`src/lib/stanford-auth.ts`, middleware).
        Evaluations should be visible without login.
  - [x] Schedule cloud sync (`src/lib/schedule-sync.ts`). Keep the localStorage store and
        ICS export.
  - [x] Analytics (`/api/track`, `analytics_events`) and the feedback form (`app_feedback`).
  - [x] MCP server (`src/lib/mcp/`) and its route.
  - [x] The shutdown banner (`src/components/shutdown-banner.tsx`).
- [x] Delete `.env.local`'s placeholder values and confirm the app still starts.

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

Legend: **PORT** = port to files · **REMOVE** = remove/disable · **DUMP** = already covered by
the JSON dump (drop the DB path, keep the dump path). "Stage" is the PLAN.md stage that handles it.

#### Clients and shared helpers
| Touchpoint | What it does | Decision | Stage |
|---|---|---|---|
| `src/lib/supabase.ts` | Browser client, throws if env missing | REMOVE once callers are gone | 1 / 6 |
| `src/lib/supabase-server.ts` | SSR cookie client (only `auth/callback`) | REMOVE | 1 |
| `src/lib/supabase-admin.ts` `getPublicClient` / `getServiceClient` | anon + service-role clients | REMOVE | 1 / 3 |
| `src/lib/supabase-admin.ts` `mergeCourseRows`, `FULL_/LIGHT_COURSE_COLUMNS` | Pure row-merge helper used by `catalog-dump.ts`, course routes, tests | KEEP the helper; move it (e.g. to `src/lib/course-rows.ts`) when the file is deleted | 6 |

#### Runtime reads (API routes / server libs)
| Touchpoint | Table | Decision | Stage |
|---|---|---|---|
| `src/app/api/courses/route.ts` | `courses` (+ Supabase Storage fallback URL) | DUMP: already reads `data/catalog/*.json` first; drop DB + storage fallback | 1 |
| `src/app/api/courses/[courseId]/route.ts` | `courses` | DUMP: dump lookup exists; DB fallback → 404 | 1 |
| `src/app/api/courses/batch/route.ts` | `courses` | DUMP: currently DB-only; read from dump | 1 |
| `src/lib/departments.ts` | `courses` | DUMP: dump path exists; drop DB path | 1 |
| `src/app/api/evaluations/route.ts` | `evaluations` (+ Stanford gate, sentiment, Vercel shared cache) | PORT → `data/evals/`; remove `getStanfordUser` gate | 1 (gate) / 3 |
| `src/app/api/instructors/[slug]/route.ts` | `evaluations` | PORT → `data/evals/`; remove gate | 1 / 3 |
| `src/app/api/class-years/route.ts` | `course_class_years` | PORT → `data/class-years.json`; remove gate (empty until stage 4) | 1 / 4 |
| `src/lib/comment-sentiment.ts` | RPC `comment_sentiment_for`, fallback `comment_sentiment` | REMOVE (stage 5 default); optional PORT | 5 |
| `src/lib/shared-evaluation-cache.ts` | Vercel `getCache`, not Supabase, but only exists to save DB reads | REMOVE with eval port | 3 |

#### Auth / multi-user (all REMOVE)
| Touchpoint | Notes | Stage |
|---|---|---|
| `src/lib/stanford-auth.ts` (`getStanfordUser`, `bearerToken`) | gates evals, class-years | 1 |
| `src/lib/auth-store.ts`, `src/components/auth-provider.tsx`, `account-button.tsx`, `stanford-login-button.tsx`, `src/lib/login-nudge.ts`, `src/lib/auth-errors.ts` | sign-in UI/state | 1 |
| `src/app/auth/callback/route.ts`, `src/lib/auth-callback.ts`, middleware `?code=` redirect (`src/middleware.ts` ~L125) | OAuth callback | 1 |
| `src/app/layout.tsx` L49–55 | preconnect to `NEXT_PUBLIC_SUPABASE_URL` | 1 |
| `src/lib/get-user-id.ts` | user id for sync/analytics | 1 |
| `src/lib/schedule-sync.ts`, `src/hooks/use-sync-schedule.ts` | `user_schedules` cloud sync (keep localStorage store + ICS) | 1 |
| `src/lib/ignored-clashes.ts` L102/122 | `user_schedules.ignored_exam_clashes`; keep the local part, drop the DB read/write | 1 |
| `src/lib/mcp/*` (`data.ts`: `user_schedules`, `evaluations`, `course_class_years`; `auth.ts`), `src/app/api/mcp/route.ts`, `src/app/.well-known/oauth-protected-resource/**` | hosted MCP server | 1 |
| `src/app/oauth/consent/page.tsx`, `src/components/oauth-consent.tsx`, `src/app/connected-apps/page.tsx`, `src/components/connected-apps.tsx`, `src/app/connect/page.tsx` | Supabase OAuth server UI | 1 |
| `src/app/api/track/route.ts`, `src/lib/analytics.ts`, `src/components/analytics-provider.tsx` | `analytics_events` | 1 |
| `src/lib/humanbehavior.ts`, `src/app/HumanBehaviorInit.tsx` | third-party analytics keyed by Supabase user id | 1 |
| `src/app/api/feedback/route.ts`, `src/lib/feedback.ts` | `app_feedback` | 1 |
| `user_schedule_history` | written only by a DB trigger; read only by `scripts/restore-schedule.mjs` | 1 / 6 |

#### Scripts
| Script | Tables | Decision | Stage |
|---|---|---|---|
| `scripts/scrape-sections.mjs` | `courses` read (`loadCourses`), upsert/update/clear-stale | PORT: `--out` + merge into `full.json`; drop env requirement | 2 |
| `scripts/dump-catalog.mjs` (`fetchAll`, `fetchEvaluationIndex`, `buildCatalogDump`) | `courses`, `evaluations` | PORT: extract shaping logic, feed it from files | 2 |
| `scripts/scrape-evaluations.mjs` | `evaluations` read/insert/update, `courses` read/update (`refreshMetrics`) | PORT → `data/evals/` + catalog JSON | 3 |
| `scripts/patch-local-dump.ts` | reads `evaluations`, `courses` | PORT: its rating logic feeds `--metrics-only` | 3 |
| `scripts/audit-ratings.ts` | reads `evaluations`, `courses` | PORT to local evals or REMOVE (dev audit tool) | 3 / 6 |
| `scripts/scrape-carta-class-years.mjs` | reads `courses`, upserts `course_class_years` | PORT → `data/class-years.json` | 4 |
| `scripts/label-comment-sentiment.mjs` | REST `comment_sentiment` | REMOVE (default) / optional PORT | 5 |
| `scripts/label-traffic-class.mjs` | REST `analytics_events` | REMOVE | 6 |
| `scripts/restore-schedule.mjs` | REST `user_schedules`, `user_schedule_history` | REMOVE | 6 |
| `package.json` scripts using `--env-file=.env.local` / `--external:@supabase/supabase-js` | — | update with the scripts above | 2–6 |

#### Comment-only mentions (no action beyond wording)
`src/lib/catalog-paths.ts`, `cart-store.ts`, `course-mapper.ts`, `evaluation-cache.ts`, `store.ts`,
`production-host.ts`, `src/app/sitemap.ts`, `src/middleware.ts` L102; `src/app/privacy/page.tsx`
describes Supabase hosting (update or remove the page in stage 6).

#### Tests that depend on Supabase
- **Remove with their feature:** `schedule-sync-*.test.ts` (9 files), `sign-out-resets-sync`,
  `auth-sign-out-other-tab`, `auth-callback`, `stanford-auth`, `track-route-bot-filter`,
  `track-route-host`, `mcp-hosted`, `schedule-history` (PGlite + migration), `restore-schedule`,
  `humanbehavior-bot-guard`, `humanbehavior-identify`, `comment-sentiment-lookup` (stage 5),
  `tests/helpers/user-schedules-table.ts` (`fakeSupabase`).
- **Repoint at file-based code:** `courses-route-cache`, `courses-route-shards` (mock
  `supabase-admin`), `evaluations-route-cache`, `shared-evaluation-cache` (mock `supabase-admin`
  + `stanford-auth`), `dump-catalog-scraped` (fake supabase-js tables → file inputs, stage 2),
  `scheduled-course-page` (imports `mergeCourseRows` from `supabase-admin`; update import when moved).
- **Only mock a removed module, need a small mock edit:** `ignored-clashes`, `repeatable-courses`,
  `cart-two-tabs`, `site-header-links`, `site-canonical-host` (mock `@/lib/supabase`,
  `auth-store`, `stanford-login-button`, `auth-provider`, `analytics-provider`, `HumanBehaviorInit`).
- `comment-sentiment.test.ts` tests pure helpers; keep or drop with stage 5 choice.
