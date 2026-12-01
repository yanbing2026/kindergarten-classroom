# OPENCODE-TEST-009 — Production browser regression: account-name validation & legacy login

**Result: A PASS · B FAIL (production defect) · C PASS · D PASS · E PASS · F BLOCKED · G PASS.**
**Defect found → execution stopped before proposing/applying a fix (per issue #94).**

> **Update 2026-12-01:** `TEST-009-DEFECT-1` is **fixed in production** — Worker `blockquest-api`
> was redeployed as version 5 (`01bee0c5-a8a6-4d24-a9de-2cb299e069f0`, 2026-12-01T23:03:44Z) under
> issue #96. The 24-character creation case now passes; see
> [`OPENCODE-TEST-009-POST-DEPLOY.md`](OPENCODE-TEST-009-POST-DEPLOY.md).

Issue: https://github.com/yanbing2026/kindergarten-classroom/issues/94
Production under test: https://blockquest-classroom.pages.dev/ (app version `v2-20261201-account-name-contract`)
Merge commit: `cbf4a10597181c339602088c88b1e30483cc0f6a`
Deployment run: https://github.com/yanbing2026/kindergarten-classroom/actions/runs/46756602220

## 1. Environment

| Item | Value |
| --- | --- |
| Site | `https://blockquest-classroom.pages.dev/` |
| Observed app version | `v2-20261201-account-name-contract` |
| Worker host | `blockquest-api.yanbing2004.workers.dev` |
| Browser | Google Chrome `158.0.8127.88`, headless, Linux |
| Device / viewport | 1280×900 headless desktop; no mobile emulation, no physical hardware |
| Driver | `puppeteer-core` 25.19.0 (real Chrome) |
| Test window (UTC) | `2026-12-01T22:20:16.801Z` → `2026-12-01T22:20:32.352Z` (final run) |
| Accounts | synthetic, randomly generated; referenced as TEST-009 aliases only |

## 2. Per-case results

| # | Scenario | Result | Observed |
| --- | --- | --- | --- |
| A | Create 2 characters (min) | **PASS** | `POST /salt` 200, `POST /create` 200, `GET /me` 200; account authenticated, greeting `Hi, <name>!`. |
| B | Create 24 characters (max) | **FAIL** | Contract-valid 24-char ASCII name accepted by the client, but `POST /create` returned **400 `{"ok":false,"error":"bad_request"}`**; UI showed `Network error, try again.` Not created. **Production defect — see §4.** |
| C | Create 1 character | **PASS** | Client rejected with `Use 2–24 letters, numbers, spaces, _ or -.`; **0** Worker requests. |
| D | Create 25 characters | **PASS** | Programmatically set value rejected with the same message; **0** Worker requests. Typing 25 chars is truncated to 24 by `maxlength="24"` (sub-case D2, no submit). |
| E1 | Create disallowed symbol (`Bob!`) | **PASS** | Client rejected; **0** Worker requests. |
| E2 | Create non-ASCII (`小明`) | **PASS** | Client rejected; **0** Worker requests. |
| F | Login with a real legacy account | **BLOCKED** | No authorized pre-existing legacy account/fixture; creating legacy records in production is forbidden. |
| G | Ordinary valid login | **PASS** | `POST /login` 200, `GET /me` 200; authenticated, greeting shows the account name. |
| F2 | (supplementary) Login with non-ASCII name | **PASS** | Client did **not** show the create-only message; `POST /login` reached the server and returned `401 bad_credentials`. Proves the login path does not apply the create-only 2–24 rule. |

## 3. Login path (create-only vs login)

- `submitAccount()` applies the strict `^[A-Za-z0-9 _-]{2,24}$` rule only when `mode === 'create'`.
- Login only requires a non-empty name. F2 confirms a non-ASCII name is sent to `POST /login` and gets `401 bad_credentials` (not `400 bad_request`), i.e. the Worker `/login` non-empty check accepted the name shape.
- A real legacy account login (F) remains **BLOCKED** for lack of an authorized fixture; F2 supplements but does not replace it.

## 4. Defect TEST-009-DEFECT-1 — Worker fix is not deployed

**Summary:** The deployed production Worker still enforces the pre-BUG-002 name limit, so the merged client/Worker contract is only half live. Creating 21–24 character names fails in production.

**Observed:**
- A contract-valid 24-character ASCII name is accepted by the deployed client.
- `POST /create` returns **HTTP 400 `{"ok":false,"error":"bad_request"}`**; UI shows `Network error, try again.`
- A 2-character name succeeds through the same flow (`/create` 200, `/me` 200), so the failure is specific to long names, not to PIN/salt handling.

**Root cause:** Merging #93 deployed only the static Cloudflare Pages site. The Worker (`worker/src/index.js` + new `worker/src/validation.js`) needs a separate `npx wrangler deploy`. The production Worker has **not** been redeployed since **2026-11-01T13:07:35Z** (version 4, id `7ef51777-cdda-4220-aca1-59729c0c71ca`), i.e. before the BUG-002 merge on 2026-12-01.

**Impact:** Account names of 21–24 ASCII characters remain impossible to create in production; the client advertises 2–24 but the server rejects >20. The client-side create-only/login behavior and charset rejection are live; the Worker-side length/charset contract is not.

**Not applied:** No fix was applied. Per issue #94, a found defect is reported and execution stops before proposing a fix.

## 5. Cleanup

- Synthetic accounts created: **1** (TEST-009A, 2-char). Deleted via the supported **Delete account** flow (`DELETE /player` → `200 {"ok":true}`), local state cleared, and the post-delete dialog shown.
- Cleanup proof: two `/salt` calls for the same name return **different** (random) salts, proving no player row remains. Re-checked externally after the run → both names GONE.
- The 24-character case was **never created** (400). No other accounts were created or modified.

## 6. Reproduction (case B)

1. Open `https://blockquest-classroom.pages.dev/` (expect `v2-20261201-account-name-contract`).
2. Open **Create account**, enter a **24-character** ASCII name matching `^[A-Za-z0-9 _-]{2,24}$` and a 4–6 digit PIN, submit.
3. Observe the client accepts the name, sends `POST /salt` then `POST /create`, receives **400 `bad_request`**, and shows `Network error, try again.`
4. Compare: a 2-character name completes creation (`/create` 200) and reaches authenticated state.

## 7. Limitations / not tested

- Single synthetic account; headless desktop Chrome only; no physical device, mobile emulation, or other browsers.
- Legacy-account login (F) BLOCKED for lack of an authorized fixture.
- No application/Worker code, schema, secrets or production configuration changed; no deploy/merge performed.

## 8. Artifacts

- `results.sanitized.json` — machine-readable, redacted (no PINs/tokens/cookies/salts/playerIds/bodies).
- Screenshots: A (create authenticated, login authenticated, delete), B (24-char failure), C/D/D2/E1/E2 (client rejections), F2 (legacy-path supplementary).
