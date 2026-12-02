# Standing Orders — Build 3a

Current as of 2026-12-01. Read this, then `prd.md`.

## 0. Pick up here

**>>> RESTART THE LOOP FIRST (stopped 2026-12-01 by the user, clean stop) <<<**
B78.tests is DONE (00c4dd8); B78.impl (calendar day view in landscape) is the only PENDING task.
From the repo root:
```bash
PATH="/root/.local/bin:$PATH" ./ralph.sh --max 1
```
Then U19 in `prd.md` (deploy over the air, check the calendar in both orientations). U18 passed
2026-12-01; B79 (Coach keyboard in portrait) is HOLD, low priority. Commits since 0e277e8 are
not pushed.


**Build 3a follow-ups (2026-11-29).** The loop finished B60–B67, B69 and B70 on 2026-11-19
(last 0e277e8). U15 passed. U16 was deployed as 0e277e8 (revision 0000012, phone OTA on
preview); steps 1–7 pass on both clients, **step 8 is not done yet** (Coach usage vs the
Anthropic console, and `python scripts/coach_metrics.py --csv /tmp/coach` from `backend/` with
the venv active). U16's findings became D133–D140, B71–B77 and U18 (committed 2116eaa):
Pomodoro Recordings section and Pomodoro-only Activity picker, Recordings grouped by month,
highlighted Activity in the phone's save sheet, a Coach tab on both clients (calendar button
stays), Reject renamed End conversation, the Coach input kept above the Android keyboard
(first), and landscape. **Running now:** `./ralph.sh --max 14` for B71–B77, started
2026-11-29. **Next:** when it finishes, U18: `./deploy.sh`, then a new preview APK
(`cd mobile && eas build --profile preview --platform android`; landscape is native config),
then U18's six checks. Commits since 0e277e8 are not pushed. Do not rerun the `--max 8`
backend loop below; that work is done.

**Earlier (2026-11-05 to 2026-11-19):**

**Build 2c is complete (2026-11-04).** The loop did B47–B55. U11 passed cold (343/343). U12
deployed and rebuilt the preview APK only: the development build was skipped on purpose,
because the "(Dev)" app is unused. Rebuild it with `eas build --profile development --platform
android` when needed. U13 passed after three fixes found at the gate, all deployed (last
a96a67e): B56 (the React Compiler froze the phone's Pomodoro display; mobile Jest now runs the
compiler, see GOTCHAS), B57 (ask for notification permission on Start), and B58 (countdown
rounds up; web tone unlocked on Start). Mobile 354, web 187, backend 301. Pushed to origin/main.

**Python 3.12 (2026-11-05):** done and live. Python 3.12 is from the deadsnakes PPA (system
`python3` stays 3.10), `backend/venv` is 3.12, and the Dockerfile uses `python:3.12-slim`.
Backend tests pass 301/301. Deployed as c3cb226 (revision 0000009, healthy). The user confirmed
their data loads through it.

**Build 3a is designed (2026-11-05)** and written as `prd.md`: the AI planning coach for one
day (D92–D121), tasks B59–B67 with B68 on HOLD, USER steps U14–U16. Build 2c's PRD is archived
at `docs/prd-build2c-completed.md`. `CONTEXT.md` gained Coach, Coaching conversation,
Proposal, Coach note, Goal, Intended length, Start reminder. `future-work.md` gained week
planning (Build 3b), Goals, a Coach tab, the note accuracy check, cost per user, and native
Start reminders. Committed and pushed as 3355c6c. **U14 (2026-11-06):** steps 1–3 done (workspace with
$10 limit, key, `anthropic==2.6.0` pinned); step 4 done in the portal (secret `anthropic-api-key`,
env `ANTHROPIC_API_KEY`, revision 0000010 healthy). U14 DONE. **D122 added:** a Coach rehearsal (U17) on the user's subscription before B60,
producing `backend/app/prompts/coach_system.md`. B60–B67 are `HOLD (until U17)`.
**U17 done (2026-11-18):** the user signed off on `coach_system.md`; findings and prompt size
are in `progress.md`. U17 added D123–D132 and task pairs B69/B70 (app-wide clock, Save as
Recording), placed before B65 and B67. **Done since (2026-11-19):** B60–B67, B69 and B70 (20 loop
tasks). The plan was to run the loop for the 8 backend tasks only (`--max 8`, B60–B63), then U15 (deploy,
first real conversation, link check) before the remaining 12 client tasks, so a Coach problem
found at U15 isn't built on. Start reminders go through Google Calendar, so no APK
build is expected.

**Build 2b is complete (2026-10-25)**: U9 and U10 passed; PRD archived at
`docs/prd-build2b-completed.md`. **Build 2c is designed (2026-10-29)** and written as `prd.md`
(D80–D91, U11, B47–B55, U12 rebuild, U13 gate): Pomodoro on both clients, an actionable phone
notification, and the 2b follow-ups. Next: U11 (cold-run check), then run the loop. Python 3.12
is a separate, deferred task with a verify-first plan.

**Build 2a is code-complete, including the B12 follow-ups.** Every loop task in `prd.md` is
DONE (47), none blocked. Verified 2026-10-03 against the final commit: backend 210, mobile 210
(tsc clean, Android export builds), web 75 (`npm run build` clean); the D13 parity fixture is
untouched. B12 steps 1, 2, 4, 6, 7, 8 passed on 2026-10-03. Its findings became B16–B18 (edits
to pushed Blocks wait for Push, D43 revised), B26–B28 (plans avoid busy time via opt-in
`avoid_existing`; mobile date picker; web plans now come from the server's Generate), B29
(true-length mobile Blocks), B30 (empty duration fields), B31 (web action bar), B32 (phone
exports inline).

**B19 is done** (2026-10-04, live MySQL at `b8c9d0e1f2a3`). B12 step 3 passed under revised D43.
Step 5 passed for busy-time avoidance but exposed B33: a no-history Activity was generated at
0 seconds on mobile (web fell back to 30 min instead of D40's 10).

**Phase 6 is complete (2026-10-06).** The app runs on Azure at `https://api.stopwatchscheduler.app`
(Container Apps + MySQL Flexible B1ms, South Central US, `rg-stopwatch`); the phone runs the
standalone EAS preview build beside the "(Dev)" build; the gate passed on mobile data. **Azure
holds the only real data**; local MySQL is a dev sandbox. Updates ship with `./deploy.sh`
(commit first). Fixes found during the U-steps are in GOTCHAS (idle DB connections, the service
worker and the OAuth callback, npm `ECONNRESET` in builds, saved URL after install-over).

**Build 2b is designed (2026-10-15)** and written as `prd.md` (D66–D79, tasks B34–B46, USER
U9 and U10). Phase 6's PRD is archived at `docs/prd-phase6-completed.md`. Next: run the loop;
U9 (one APK rebuild for over-the-air updates) as soon as B34 lands. Build 2c (Pomodoro,
notification Stop) is HOLD and gets its own design session after 2b ships. The AI planning
coach is in `future-work.md`, to follow once these features are in; multi-user (D51) after.

Small follow-ups: move the backend venv and image to **Python 3.12** together (Google's client
warns that 3.10 is end of life); note the Azure **Free services** result in U3. The EAS CLI
update is now part of U9.

Loose end: Recording 11's Google event ("To poydras: teleport", 2026-09-26 02:45 CDT) is still
on the user's Google Calendar. Build 2a removed Recording push, so the app cannot remove it; the
user deletes it in Google by hand if wanted. Do not delete it unasked.

Parked items from the phone-check sessions — raise when there is room, do not fix unasked:

1. The Activities screen shows "Offline" on any query error, including a 401. Recordings and
   Schedule may share the pattern.
2. The mobile suite may not be green on a cold run (9 failures cold, 143/143 warm, once). One
   `npx jest --ci --clearCache` then a cold run would settle it. Matters because every Ralph
   iteration runs cold.
3. `app.json` URL scheme is still the template default `mobile`, not `stopwatchscheduler`.
4. The Expo dev client's floating Tools button is switched off (it covered the Settings gear);
   `(tabs)/_layout.tsx` has a dev-only gear nudge that can go once that is not a concern.

**If the loop is run again:** run it from a Windows Terminal **Ubuntu** tab (or `wsl` from
PowerShell), not a VS Code terminal, as
`cd /root/Stopwatch-scheduler && PATH="/root/.local/bin:$PATH" ./ralph.sh --max N --model claude-opus-5-5`
— `claude` is not on every shell's PATH. Keep that tab open until "All tasks complete!"; closing
it kills the loop, and **Ctrl+Z suspends it** (`fg` resumes). `ralph.sh` writes no log file.
A session started in VS Code is a child of `vscode-server` and cannot free its memory;
two runs were OOM-killed that way on 2026-09-08. Close VS Code entirely (check
`pgrep -cf vscode-server`) and stop Metro (`kill -15 $(pgrep -f "expo start")`). Read the loop
entries at the top of `GOTCHAS.md` first.

**If an iteration is OOM-killed, the recovery drill is:**

1. `git status --short` — the killed iteration's work is uncommitted; committed work is safe.
2. Delete the orphaned `.tests` file it left untracked (GOTCHAS entry 2).
3. `git checkout` any modified implementation file, and `git checkout prd.md` if the task was
   marked DONE without a commit.
4. Confirm clean: from `mobile/`, `npx jest` and `npx tsc --noEmit`.
5. Re-run `./ralph.sh` with the number of tasks still PENDING. `prd.md` is the source of truth.

---

## 1. What to read

| File | Why |
|---|---|
| [roadmap.md](roadmap.md) | Phases 1–6 and decisions D1–D20. Settled; work within them. |
| [prd.md](prd.md) | The phase in flight. Tasks marked USER are for the user, not the loop. |
| [CONTEXT.md](CONTEXT.md) | Glossary. Product names differ from code names; use the product names in prose and new code. |
| [GOTCHAS.md](GOTCHAS.md) | Failure modes with symptoms. Read before debugging a 500, an auth error, or green tests beside a broken app. |
| [docs/adr/](docs/adr/) | Why React Native, and why one bearer token with no tenancy. |
| [DIAGNOSTIC.md](DIAGNOSTIC.md) | API surface, schema, runtime expectations, verification checklist. |
| [future-work.md](future-work.md) | Deferred scope. Not scheduled. |

## 2. State of the repo

- Backend suite **192** passing; web **55**; mobile **192** across 16 suites. Backend on 8000, Vite on 3000 proxying `/api`. The mobile suite runs from `mobile/`: `npx jest --ci`, `npx tsc --noEmit`, `npx expo export --platform android`. Redirect test output to a file rather than piping it (GOTCHAS).
- Google OAuth is published to production (2026-09-16), so the refresh token no longer dies weekly. Credentials refresh on use.
- Live MySQL is at Alembic head `a7b8c9d0e1f2` (Build 2a schema, migrated 2026-09-29). Pre-migration backup: `~/stopwatch-before-build2.sql`.
- Phases 1–4 complete. Phase 5 builds 1 and 1b complete (P10, P21 passed). Build 2a code-complete; only B12 is open. Task status lives in `prd.md`, per-task notes in `progress.md`.
- `frontend/dev-dist/sw.js` is untracked and gitignored as of 2026-09-23 (regenerated by every Vite dev run).

## 3. Decisions that shape day-to-day work

Full table in `roadmap.md`. The ones that matter most while executing:

- **D6/D7** The new frontend is React Native + Expo **dev build** (not Expo Go), Android first, iOS kept buildable via stubs.
- **D3** Auth is one static bearer token checked in middleware. No users table, no owner columns.
- **D4** The test suite keeps `create_all` in `conftest.py`. Schema drift is caught by `test_migrations.py` running `alembic check` against throwaway SQLite.
- **D10/D15** The gate lands before the backend is bound to `0.0.0.0`. Alembic lands any time before deploy.
- **D11 (revised 2026-09-10)** `frontend/` stays permanently beside `mobile/`. P11 is CANCELLED. Build 2 onward plans features for both clients; `CORS_ORIGINS` stays.
- **D13** `backend/tests/fixtures/generate_parity.json` is frozen regression data. If a strategy change breaks parity, the strategy is wrong.
- **D14** Google OAuth never runs on the phone. The user authorizes once from a laptop; `token.pickle` is global.
- **D20** Tests are written by a separate loop iteration from the task's acceptance criteria, before the implementation iteration. PRD tasks are paired `N.tests` / `N.impl`. Keep that pairing in every PRD you write.

## 4. Phase 4 — done

Archived at `docs/prd-phase4-completed.md`. Alembic owns the live schema: `alembic current` is at head, `alembic check` is clean, and `tests/test_migrations.py` fails on any model change without a revision. Task 8 landed: a Recording with a `task_id` creates the Activity's Time Log and updates its average.

How USER tasks worked, for the next PRD that has them:

- **Task 3:** set `API_TOKEN` in `backend/.env` and `frontend/.env`, restart uvicorn with `--host 0.0.0.0`, verify from the phone's browser that `/api/health` is 200 and `/api/tasks/` is 401.
- **Task 6:** `alembic revision --autogenerate -m baseline` against live MySQL, review booleans as `TINYINT(1) NOT NULL DEFAULT 0`, then `alembic stamp head`. Never `upgrade` — the tables exist.

The loop never picks a `USER` status; it picks the first `PENDING`.

## 5. Phase 5 — builds 1 and 1b are `docs/prd-phase5-completed.md`; Build 2a is `prd.md`

All loop tasks are done. P1, P5, P10, P21 are USER-DONE.
Decisions D22–D33 in `roadmap.md` shaped build 1; D34–D38 in `prd.md` shaped build 1b.
P11 (delete `frontend/`) is CANCELLED — see D11.

**Build 2a** (`prd.md`) moved the calendar from Recordings to Activities: the Bank lists
Activities, a placement is a Schedule Item on its date's one Schedule (ADR 0003), per-placement
block length via an Edit block toggle, Push day / Remove day (one up-front dialog), edits to a
pushed Block update its Google event, Regimen Apply fixed with a `tz_offset` day shift, Save and
Apply append to the day, visible feedback on Save and Push, and hand-entered Recordings. Both
clients. Decisions D39–D50 are in `prd.md`; the glossary gained Bank and Block.

**Build 2b** is stubbed in `prd.md` as HOLD (B20–B25), each needing a design pass before tasks:
quadrant picker, daily Frog pick UI (server already enforces one per day), selectable
Strategies, Pomodoro, a Stop button on the notification (native, needs an EAS rebuild), and
Peak hours as the suggested start time.

Deferred, not Build 2 (`future-work.md`): a per-week list of needed Activities, save a calendar
day as a Regimen, plan vs actual on the calendar. Polish: text over the cloth mural is hard to
read — not a task unless the user raises it.

The user also wants per-account users after deploy (memory: multi-user intent), which supersedes
ADR 0002's premise. Not scheduled; prefer transition-friendly choices only when they cost nothing.

## 6. Phase 6 — deploy

Host is **Azure** (D21) — chosen for practice, not cost. Expect a managed MySQL, the backend in a
container, and platform-issued TLS. Not open: TLS is mandatory; `alembic upgrade head` is a
deploy step; `mysqldump` the data → restore → `alembic stamp head`; `GOOGLE_REDIRECT_URI` →
`https://<host>/api/auth/callback`, registered verbatim, backend restarted; the user
authorizes Google once from a laptop; `EXPO_PUBLIC_API_URL` → public host, rebuild. Verify from
cellular with Wi-Fi off.

## 7. Verification gates

1. **Phase 4a:** `curl http://<lan-ip>:8000/api/tasks/` → 401; with `-H "Authorization: Bearer $API_TOKEN"` → 200. Web app at `localhost:3000` still lists recordings.
2. **Phase 4b:** pytest green; add a throwaway column to a model with no revision → `test_migrations.py` fails; remove it → green. `alembic current` on MySQL shows head.
3. **Build 1 (P10):** on a physical Android phone against the LAN backend — start recording, lock the screen 10+ minutes, unlock, stop; duration matches wall time within 1s; notification was visible while locked; save lands in MySQL. Airplane mode: record and save → queued; airplane off → appears in `GET /api/sessions/`.
4. **Build 1b (P21), the gate to Build 2:** drag a recording onto the calendar, move it, reopen the app and confirm it stuck; today's Google events show and cannot be dragged; push a recording and a whole regimen to Google, push the regimen twice and get no duplicates; export recordings as CSV from Settings; the background renders with text still readable.
5. **Build 2a (B12), the gate to Build 2b:** the eight steps in `prd.md` — Bank drops and repeats,
   Edit block resize, Push day and Google following moves, Remove day's two choices, Generate
   around existing Blocks, Regimen Apply at the right times, a hand-entered Recording, and the
   web slot picker.
6. **Phase 6:** gate 3 from cellular with Wi-Fi off.

## 8. Traps

- **Green tests do not prove the app works.** Until 4b lands, the suite builds SQLite from the models and cannot see MySQL drift. Green suite plus a 500 is the signature; see GOTCHAS.
- **The API-only surface is deliberate** until build 2. Three strategies, peak-hours, and the priority flags have no UI. Do not wire them early.
- **Timer drift in the old `useStopwatch.ts` is a bug** (`+10` per tick instead of timestamp subtraction), not a platform limit. `frontend/` is no longer frozen, so it can be fixed when asked; do not cite it as a reason for native.
- Config changes need a backend restart; env is read once at import.
- Collection endpoints need trailing slashes; FastAPI 307s without them.
- `token.pickle` is a credential. It is gitignored; keep it that way.

## 9. How the user works

- Concise and direct. No preamble, no restating the question.
- Never commit or push unless explicitly asked. Stage files by name.
- `kill -15` before `kill -9`.
- Markdown links for file references, never backticks around paths.
- They push back on thin reasoning and expect the pushback answered, not absorbed.
