# BlockQuest API (Cloudflare Worker + D1 Backend)

Cloudflare Worker and D1 SQLite backend for BlockQuest Classroom. Replaces the legacy Supabase backend with a low-latency, zero-cost-tier, edge-hosted API.

API Contract: See [`docs/cloud-backend-d1.md`](../docs/cloud-backend-d1.md).

---

## 1. D1 Database Setup

Create the D1 database:

```bash
npx wrangler d1 create blockquest-classroom
```

Copy the returned `database_id` into `worker/wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "blockquest-classroom"
database_id = "<YOUR_D1_DATABASE_ID>"
```

Apply the schema (`worker/schema.sql`):

```bash
# Local development database
npx wrangler d1 execute blockquest-classroom --local --file=./schema.sql

# Production Cloudflare D1 database
npx wrangler d1 execute blockquest-classroom --remote --file=./schema.sql
```

---

## 2. Secrets Configuration

`TOKEN_SECRET` is **required** for a normal deployment. It is the signing key for all auth tokens;
the Worker does not fall back to a default value (see §3.6.1).

Set it in Cloudflare:

```bash
npx wrangler secret put TOKEN_SECRET
# Enter a strong 32+ character random secret when prompted
```

`JWT_SECRET` and `AUTH_SECRET` are accepted as legacy aliases for compatibility, but production and
staging should use `TOKEN_SECRET`. Never commit a token or create a `.env` in this repository (it
has no `.gitignore`, so the file would be tracked and published).

---

## 3. Deployment

> This Worker is a **separate deployment target** from the Cloudflare Pages site.
> A merged Pages deploy does **not** deploy this Worker, and a successful Pages run
> says nothing about the API version that is live. Full procedure, matrix and
> rollback steps: [`docs/release-runbook.md`](../docs/release-runbook.md).

Published at `https://blockquest-api.yanbing2004.workers.dev` — the Worker has **no custom route
and no custom domain** (`wrangler.toml` defines only `name`, `main`, `compatibility_date`, `[vars]`
and the D1 binding), so the `workers.dev` URL is the production endpoint used by
`js/cloud-api.js`.

### 3.1 Preflight

```bash
cd worker

node -v                          # Node 22 required (wrangler 4.159.0 engines: >=22.12.0)
npx wrangler@4 --version         # record the version used for this release

git status --porcelain           # must be empty
git rev-parse HEAD               # the commit being released

npx wrangler@4 deploy --dry-run --outdir /tmp/wrangler-dryrun   # bundles, uploads nothing
npx wrangler@4 whoami            # account + token permissions
npx wrangler@4 deployments status # current version, to keep as the rollback target
npx wrangler@4 secret list       # names/types only — never prints values
# Fail-closed check: confirm TOKEN_SECRET (or an alias) is present. A missing secret makes the
# Worker return 500 server_error on every request (no default fallback). `secret list` proves the
# name exists but not that the runtime value is usable; verify with the smoke checks in §3.3.
```

Bindings, by name and type only (values live in Cloudflare, not in this repo):

| Binding | Type | Source |
| --- | --- | --- |
| `DB` | D1 database (`blockquest-classroom`) | `wrangler.toml` |
| `ALLOWED_ORIGINS` | plain-text environment variable | `wrangler.toml` `[vars]` |
| `TOKEN_SECRET` | secret | `wrangler secret put TOKEN_SECRET` (§2) |

`--dry-run` prints `env.DB` and `env.ALLOWED_ORIGINS` only. Secrets never appear there because
they are not part of the uploaded bundle, which is exactly why `secret list` is a separate step.

### 3.2 Deploy

Needs explicit owner approval for the exact Worker and commit. Authenticate with one of the
two Cloudflare-supported methods — never commit a token, and never create a `.env` in this
repository (it has no `.gitignore`, so the file would be tracked and published):

```bash
npx wrangler@4 login                     # interactive
# or
export CLOUDFLARE_API_TOKEN="<API_TOKEN>"  # needs Workers Scripts:Edit
export CLOUDFLARE_ACCOUNT_ID="<ACCOUNT_ID>"
```

```bash
# still in the worker/ directory from §3.1
npx wrangler@4 deploy
```

Record the `Current Version ID` and deployment time in the runbook's deployment log.

### 3.3 Post-deploy verification

```bash
npx wrangler@4 deployments status   # deployment id, version id, 100% traffic

BASE=https://blockquest-api.yanbing2004.workers.dev
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$BASE/salt" \
  -H 'Content-Type: application/json' -d '{"name":"smoke"}'   # 200
curl -s -o /dev/null -w '%{http_code}\n' "$BASE/me"           # 401 without a token
```

Then run the positive contract check (create a 24-character account, then delete it, then prove
the row is gone) exactly as written in `docs/release-runbook.md` §6.3. A `400 bad_request` on an
invalid name alone does **not** prove the new rules are live: the same 400 is returned for a valid
name with a bad payload. The discriminating check is a **successful 24-character create**.

### 3.4 Rollback

```bash
npx wrangler@4 versions list --json    # confirm the target version still exists
npx wrangler@4 rollback <version-id> -m "reason"
```

A rollback creates a **new deployment** at 100% traffic; it does not revert D1 data or any other
bound resource. Only the 100 most recent versions are rollback targets, and versions older than
30 days may be pruned unless they are among the 100 most recent or currently deployed. Owner
approval required. Verify with the same smoke checks afterwards.

### 3.5 Local tests before deploying

From the **repository root** (the tests live in the top-level `scripts/`, not under `worker/`):

```bash
node scripts/test_cloud_backend.js
node scripts/test_account_name_contract.js
```

Node 22 is required: two of these tests use the global `crypto` object, which Node 18 does not
provide, so they fail with `ReferenceError: crypto is not defined` on the host default Node 18.

The workflow config (`.github/workflows/validate.yml`) pins `node-version: 22`, but that workflow
is currently **disabled** in GitHub settings (`state: disabled_manually`), so it will not run these
for you and there is no automatic merge gate. Run them locally and paste the output into the PR.

---

## 3.6 Staging configuration (optional, owner-only)

A separate, fully isolated staging Worker can be deployed using `worker/wrangler.staging.toml`:

```bash
# Build check only (uploads nothing)
npx wrangler@4 deploy --dry-run --outdir /tmp/wrangler-staging-dryrun -c worker/wrangler.staging.toml

# Deploy staging (requires owner approval and a configured staging D1 + secret)
npx wrangler@4 deploy -c worker/wrangler.staging.toml
```

- Staging uses its own Worker name (`blockquest-api-staging`), D1 database (`blockquest-classroom-staging`)
  and `TOKEN_SECRET`. It does **not** reuse the production database_id or secret.
- The staging endpoint is `https://blockquest-api-staging.<account-subdomain>.workers.dev`.
- `worker/wrangler.staging.toml` is published by the Pages site as a tracked file. It contains no
  secrets, account IDs, or host paths. Keep `compatibility_date` and `main` in sync with
  `worker/wrangler.toml`.

### 3.6.1 Secret fail-closed (fixed; prerequisite for trusted staging)

As of this change, `worker/src/index.js` no longer falls back to `'default-secret-change-me'`:

- `createApp({ store, now, secret, allowedOrigins })` requires `secret` to be a non-empty string;
  missing/empty/whitespace secrets throw `TypeError` at construction.
- The Worker `fetch()` entry returns `500 server_error` when `TOKEN_SECRET`/`JWT_SECRET`/`AUTH_SECRET`
  are all missing or blank, **before** creating the store or handling any route. No D1 access occurs.
- `JWT_SECRET` and `AUTH_SECRET` remain accepted as legacy aliases for compatibility; `TOKEN_SECRET`
  is the canonical name.

`wrangler secret list` proves the Secret name exists but **not** that the runtime value is usable.
Verify fail-closed with a real request to a Worker deployed without a secret (expect 500 `server_error`
on `/salt`, `/create`, `/login`, `/me`) and normal operation with a secret present. The test suite
(`scripts/test_cloud_backend.js`) covers both paths.

### 3.6.2 A2 / A3 timing (Cloudflare CLI lifecycle)

- **A2 (no deploy)**: create staging D1, apply `worker/schema.sql`, owner generates a ≥32-char
  staging `TOKEN_SECRET` locally (not in repo, not in chat). Do **not** run `wrangler secret put`
  yet — the Worker does not exist, so `secret put` would fail.
- **A3 (owner-approved deploy)**: inject the secret at first deploy, then verify:
  ```bash
  # preflight (build check only)
  npx wrangler@4 deploy --dry-run --outdir /tmp/wrangler-staging-dryrun -c worker/wrangler.staging.toml

  # first deploy with secret (temporary file in /tmp, never in the repo tree)
  STAGING_SECRET_FILE=/tmp/staging-secret.env
  trap 'rm -f /tmp/staging-secret.env' EXIT
  printf 'TOKEN_SECRET=<staging-secret-value>\n' > "$STAGING_SECRET_FILE"
  chmod 600 "$STAGING_SECRET_FILE"
  npx wrangler@4 deploy -c worker/wrangler.staging.toml --secrets-file "$STAGING_SECRET_FILE"
  rm -f "$STAGING_SECRET_FILE"
  trap - EXIT

  # verify secret exists (names/types only, never values)
  npx wrangler@4 secret list -c worker/wrangler.staging.toml
  ```
  (`--secrets-file` accepts JSON or `.env` format; `versions upload` + `versions secret put` +
  `versions deploy <version-id> -y` is the finer-grained alternative. `versions deploy` requires a
  version id and `-y` for non-interactive use.)

### 3.6.3 CORS actual allowlist (do not assume `ALLOWED_ORIGINS` is sufficient)

`computeCorsHeaders` in `worker/src/index.js:11-50` hard-codes part of the allowlist in addition to
the `ALLOWED_ORIGINS` env var:

- `https://blockquest-classroom.pages.dev`
- `*.blockquest-classroom.pages.dev` (line 41, `endsWith`)
- `Origin: null` (lines 25-28, `file://` local tests)
- `http://localhost*` prefix (line 40)

So the staging Worker **still allows the production origin and its subdomains** even though
`ALLOWED_ORIGINS` is localhost-only. Strict `localhost-only` requires a separate CORS fix task;
TEST-010-A keeps the first phase to localhost clients only and does not create a staging Pages project.

### 3.6.4 Cleanup identity checks

Before deleting staging resources, verify the Worker name, D1 database name, and full `database_id`
match `worker/wrangler.staging.toml`:

```bash
# delete Worker (positional name, not --name; Wrangler 4.162.0 confirmed)
npx wrangler@4 delete blockquest-api-staging

# delete D1 (verify database_id first)
npx wrangler@4 d1 delete blockquest-classroom-staging
```

`wrangler delete` removes the Worker and its associated secrets, so no separate `secret delete` is
needed. Cleanup must not run automatically and must not delete by name alone.

### 3.6.5 Refresh-safe client injection (Playwright)

`KCCloud.setBaseUrl()` is in-memory only (`js/cloud-api.js:78-89`); an empty value falls back to
the production `DEFAULT_BASE_URL`. `index.html:100` loads `cloud-api.js` synchronously and
`index.html:277` calls `initCloud()` during first parse, so a plain `page.addInitScript` that calls
`window.KCCloud.setBaseUrl(...)` runs before `window.KCCloud` exists and does nothing.

Use an interceptor plus a fail-closed route:

```js
page.addInitScript(() => {
  let _kc;
  Object.defineProperty(window, 'KCCloud', {
    configurable: true,
    get() { return _kc; },
    set(val) {
      _kc = val;
      if (val && typeof val.setBaseUrl === 'function') {
        val.setBaseUrl('https://blockquest-api-staging.<subdomain>.workers.dev');
      }
    }
  });
});
// fail-closed: abort any accidental request to production
page.route('https://blockquest-api.yanbing2004.workers.dev/**', route => route.abort());
```

`setBaseUrl` in the browser console is **single-interaction only** (resets on refresh). §8.7 of the
TEST-010-A design requires an assertion that after refresh all API requests still target staging
and the production endpoint receives zero requests.

## 4. Curl Smoke Test Commands

Replace `$BASE_URL` with your local (`http://localhost:8787`) or production Worker endpoint (`https://blockquest-api.yanbing2004.workers.dev`).

> Against production: use synthetic names only, and delete the account afterwards
> (`DELETE /player` with the same `pinVerifier`) as scripted in
> [`docs/release-runbook.md`](../docs/release-runbook.md) §6.3. Leftover smoke
> accounts are real rows in D1.

```bash
export BASE_URL="https://blockquest-api.yanbing2004.workers.dev"
```

### 1. CORS Preflight
```bash
curl -i -X OPTIONS "$BASE_URL/salt" \
  -H "Origin: https://blockquest-classroom.pages.dev" \
  -H "Access-Control-Request-Method: POST"
# Expect: HTTP 204 No Content
```

### 2. Fetch Salt (Anti-enumeration: returns random salt even if user doesn't exist)
```bash
curl -s -X POST "$BASE_URL/salt" \
  -H "Content-Type: application/json" \
  -d '{"name":"Alex"}'
# Expect: {"ok":true,"salt":"..."}
```

### 3. Create Account
```bash
CREATE_RES=$(curl -s -X POST "$BASE_URL/create" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Alex",
    "pinVerifier": "w9zHq1Jv2P4K6L8M0N...",
    "salt": "YmFzZTY0c2FsdDE2Ynl0ZXM=",
    "progress": {"letters": {"stars": 5}}
  }')
echo "$CREATE_RES"
# Extract token:
TOKEN=$(echo "$CREATE_RES" | grep -o '"token":"[^"]*' | cut -d'"' -f4)
```

### 4. Login
```bash
curl -s -X POST "$BASE_URL/login" \
  -H "Content-Type: application/json" \
  -d '{"name":"Alex","pinVerifier":"w9zHq1Jv2P4K6L8M0N..."}'
# Expect: {"ok":true,"name":"Alex","playerId":1,"token":"...","progress":{"letters":{"stars":5}}}
```

### 5. Get Account Profile & Progress
```bash
curl -s -X GET "$BASE_URL/me" \
  -H "Authorization: Bearer $TOKEN"
# Expect: {"ok":true,"name":"Alex","playerId":1,"progress":{...},"updatedAt":...}
```

### 6. Save Progress
```bash
curl -s -X POST "$BASE_URL/progress" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"progress":{"letters":{"stars":10,"mastery":100}}}'
# Expect: {"ok":true,"savedAt":...}
```

### 7. Change PIN (Rotates PIN; immediately invalidates old token)
```bash
NEW_TOKEN_RES=$(curl -s -X POST "$BASE_URL/pin" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "oldVerifier": "w9zHq1Jv2P4K6L8M0N...",
    "newVerifier": "nEwVeRiFiEr9988776655...",
    "newSalt": "bmV3U2FsdDE2Ynl0ZXN4eXo="
  }')
echo "$NEW_TOKEN_RES"
NEW_TOKEN=$(echo "$NEW_TOKEN_RES" | grep -o '"token":"[^"]*' | cut -d'"' -f4)

# Old token is now rejected:
curl -s -X GET "$BASE_URL/me" -H "Authorization: Bearer $TOKEN"
# Expect: {"ok":false,"error":"unauthorized"} (HTTP 401)
```

### 8. Upload Activity Events
```bash
curl -s -X POST "$BASE_URL/events" \
  -H "Authorization: Bearer $NEW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "events": [
      {
        "clientEventId": "evt-001",
        "gradeLevel": "k",
        "subjectKey": "math",
        "unitKey": "counting",
        "eventType": "answer",
        "correct": 1,
        "firstTry": 1,
        "score": 100,
        "durationMs": 3200
      }
    ]
  }'
# Expect: {"ok":true,"accepted":1}
```

### 9. Get Parent Dashboard Report
```bash
curl -s -X GET "$BASE_URL/report?days=30" \
  -H "Authorization: Bearer $NEW_TOKEN"
# Expect: {"ok":true,"progress":[],"events":[...]}
```

### 10. Delete Account
```bash
curl -s -X DELETE "$BASE_URL/player" \
  -H "Authorization: Bearer $NEW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"pinVerifier":"nEwVeRiFiEr9988776655..."}'
# Expect: {"ok":true}
```
