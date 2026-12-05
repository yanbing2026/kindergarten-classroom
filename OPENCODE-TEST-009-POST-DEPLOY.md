# OPENCODE-TEST-009 — Post-deployment verification (Worker v5)

**Result: all applicable checks PASS. `TEST-009-DEFECT-1` is fixed in production.**
Legacy-account login remains **BLOCKED** (no authorized fixture), unchanged.

Issue: https://github.com/yanbing2026/kindergarten-classroom/issues/96
Parent: https://github.com/yanbing2026/kindergarten-classroom/issues/94
Pre-deploy report: `PRE-DEPLOY-REPORT.md` (Worker `blockquest-api`, default production, no route, source `cbf4a10`)

## 1. What was deployed

| Item | Value |
| --- | --- |
| Worker | `blockquest-api` |
| Environment | default / top-level production (no `[env.*]`, no `--env`) |
| Route | none — workers.dev only: `https://blockquest-api.yanbing2004.workers.dev` |
| Source | `cbf4a10597181c339602088c88b1e30483cc0f6a` (`origin/main`; deployed `worker/` tree byte-identical, `git diff cbf4a10 -- worker/` empty) |
| Command | `cd worker && npx --yes wrangler@4 deploy` (wrangler 4.159.0, Node 22) |
| Deployed at (UTC) | **2026-12-01T23:03:44.206163Z** |
| Deployment id | `e6aacd1a-b3d2-41cc-a488-313069239dc5` |
| New version | **5** — `01bee0c5-a8a6-4d24-a9de-2cb299e069f0`, 100 % traffic |
| Previous version | 4 — `7ef51777-cdda-4220-aca1-59729c0c71ca` (2026-11-01T13:07:35Z, still retained for rollback) |
| Bundle | 30.19 KiB / gzip 5.94 KiB |

Bindings after deploy (names/types only; no secret value read):

| Binding | Type | State |
| --- | --- | --- |
| `DB` | D1 `blockquest-classroom` / `d57c6538-1d80-4e27-9b16-10f44cf05f69` | unchanged |
| `ALLOWED_ORIGINS` | plain_text | unchanged (same string as `wrangler.toml`) |
| `TOKEN_SECRET` | secret_text | still present, value never read or rotated |

`compatibility_date` `2026-11-01`, no flags — unchanged. No D1 schema/data change, no route, no second Worker.

Deployed-bundle check (read back from the Cloudflare API after deploy):

- `{2,24}` rule present: **yes**
- charset `A-Za-z0-9 _-` present: **yes**
- old `trimmedName.length > 20` guard: **absent**
- `isValidAccountName()` call present: **yes**

## 2. Browser regression (production, real Chrome)

| # | Scenario | Result | Evidence |
| --- | --- | --- | --- |
| A | Create **2 characters** + login + delete | **PASS** | `/salt` 200 → `/create` 200 → `/me` 200; greeting shows the name; `/login` 200; `DELETE /player` 200 |
| B | Create **24 characters** + login + delete | **PASS** (was FAIL) | 24-char name accepted: `/create` 200 → `/me` 200; greeting shows the full 24-char name; `/login` 200; `DELETE /player` 200 |
| C | Create 1 character | **PASS** | Client rejected, **0** Worker requests |
| D | Create 25 characters (set programmatically) | **PASS** | Client rejected, **0** Worker requests |
| D2 | Typing 25 characters | **PASS** | `maxlength=24` truncates to 24; not submitted |
| E1 | Create `Bob!` | **PASS** | Client rejected, **0** Worker requests |
| E2 | Create `小明` | **PASS** | Client rejected, **0** Worker requests |
| F | Login real legacy account | **BLOCKED** | No authorized pre-existing legacy account/fixture; creating legacy rows in production is forbidden |
| F2 | (supplementary) login with non-ASCII name | **PASS** | Not blocked by the create-only rule; reaches `POST /login`, `401 bad_credentials` |

Environment: Chrome `158.0.8127.88` headless, 1280×900, `puppeteer-core` 25; site version `v2-20261201-account-name-contract`; run `2026-12-01T23:05:11Z` → `23:05:33Z`.

## 3. Direct Worker checks (invalid inputs only — no rows created)

`POST https://blockquest-api.yanbing2004.workers.dev/create` with deliberately invalid names:

| Input | Response |
| --- | --- |
| 1 character | `400 {"ok":false,"error":"bad_request"}` |
| 25 characters | `400 {"ok":false,"error":"bad_request"}` |
| `Bob!` | `400 {"ok":false,"error":"bad_request"}` |
| `小明` | `400 {"ok":false,"error":"bad_request"}` |

This satisfies the "Worker-side rejection" acceptance criterion without creating accounts.

## 4. Cleanup

- Created: **2** synthetic accounts (A = 2-char, B = 24-char). Both deleted through the supported
  Delete-account flow: `DELETE /player` → `200 {"ok":true}`, local state cleared, dialog confirmed.
- Proof of removal: two `/salt` calls per name return **different** random salts; re-checked
  externally with curl after the run → both **GONE**.
- Direct 400 checks used invalid names only, so they created no rows.
- No other accounts were created, modified or inspected.

## 5. Status of the defect

`TEST-009-DEFECT-1` (Worker did not run the merged account-name contract) is **fixed in production**
by deploying version 5. Root cause was process, not code: merging to `main` deploys only the static
Pages site; the Worker needs `cd worker && npx wrangler deploy`, and no workflow does that.

Follow-up (separate PR, not done here): add a gated Worker deploy job or make `AGENTS.md` state that
"merge = deploy" applies to Pages only, so the two releases cannot drift again.

## 6. Artifacts

- `results.post-deploy.sanitized.json` — redacted (no PINs, tokens, salts, playerIds, bodies, headers)
- `post-deploy/*.png` — 12 screenshots: A/B create + login + delete, C/D/D2/E1/E2 client rejections, F2 supplementary
