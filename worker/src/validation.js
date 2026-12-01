/**
 * BlockQuest Classroom - canonical account-name contract.
 *
 * Shared by the Worker (authoritative) and the client (pre-submit feedback).
 * The client keeps the same rule string inline in index.html because the PWA
 * has no build step; scripts/test_account_name_contract.js asserts that both
 * copies stay byte-for-byte identical.
 *
 * Semantics:
 *   1. Normalize with String.prototype.trim() first (both sides use JS trim,
 *      so whitespace sets are identical).
 *   2. Then match ACCOUNT_NAME_RULE: 2–24 ASCII letters, digits, spaces,
 *      underscores or hyphens.
 *   3. Length is counted in UTF-16 code units by the quantifier in the rule.
 *      Because the allowed set is ASCII-only, code units, Unicode code points
 *      and UTF-8 bytes are identical here. Non-ASCII names are rejected on
 *      both sides regardless of how many code points they contain.
 *
 * The D1 schema has no name length constraint, and the legacy Supabase RPC
 * (supabase/migrations/009_account_security.sql) uses the same 2–24 rule, so
 * aligning the Worker with the client does not require a schema change.
 */

export const ACCOUNT_NAME_RULE = '^[A-Za-z0-9 _-]{2,24}$';

const ACCOUNT_NAME_RE = new RegExp(ACCOUNT_NAME_RULE);

export function normalizeAccountName(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function isValidAccountName(value) {
  return ACCOUNT_NAME_RE.test(normalizeAccountName(value));
}
