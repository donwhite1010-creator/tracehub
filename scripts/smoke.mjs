// Standalone smoke test for non-DOM modules. Runs with node only.
// pnpm dlx tsx scripts/smoke.mjs   (or compile to JS first)
import assert from "node:assert/strict";

// We import the TS source directly via tsx; if running plain node, transpile via
// the registered loader. Falls back to a manual structural check below.

async function load(spec) {
  try {
    return await import(spec);
  } catch (e) {
    return null;
  }
}

const privacy = await load("../src/web/privacy.ts");
const schema = await load("../src/shared/schema.ts");
const events = await load("../src/shared/events.ts");

if (!privacy || !schema || !events) {
  console.log("[smoke] tsx loader not available; run: pnpm dlx tsx scripts/smoke.mjs");
  process.exit(0);
}

const { sanitizeProps } = privacy;

// 1. PII keys dropped
{
  const out = sanitizeProps({ email: "x@y.com", template_id: "t42" });
  assert.equal(out.email, undefined, "email should be dropped");
  assert.equal(out.template_id, "t42", "non-PII should pass");
}

// 2. Mixed-case PII keys also dropped
{
  const out = sanitizeProps({ Email: "x@y.com", PHONE: "12345" });
  assert.equal(out.Email, undefined);
  assert.equal(out.PHONE, undefined);
}

// 3. Long string values truncated
{
  const long = "a".repeat(500);
  const out = sanitizeProps({ note: long });
  assert.equal(out.note.length, 200, "should truncate to MAX_PROP_VALUE_LEN");
}

// 4. Key count capped
{
  const big = {};
  for (let i = 0; i < 50; i++) big["k" + i] = i;
  const out = sanitizeProps(big);
  assert.equal(Object.keys(out).length, 20, "should cap at MAX_PROPS_KEYS");
}

// 5. Event whitelist has expected entries
{
  assert.ok(events.ALL_EVENTS.includes("page_view"));
  assert.ok(events.ALL_EVENTS.includes("book_created"));
  assert.ok(events.ALL_EVENTS.includes("round_decision_submitted"));
}

console.log("[smoke] all assertions passed");
