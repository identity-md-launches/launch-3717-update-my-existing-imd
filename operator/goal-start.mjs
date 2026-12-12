#!/usr/bin/env node
// Quote the judging Goal with IMD before the owner pays. Free: POST /requests/quote validates the exact
// goal.start request and saves a priced order. It does not charge, sign or dispatch anything.
//   node operator/goal-start.mjs quote goal-start-request.json
// The request file is the site's "Download Goal body" output: {requestKey, action: "goal.start", input}.
// Payment is the owner's: pay the saved order from the owner wallet through IMD's paid-request flow
// (POST /requests/{id}/submit, x402 + EIP-712 QuoteApproval, see https://imd.fun/docs#paid). Never paste a key here.
import { readFile } from 'node:fs/promises';

const [cmd, file] = process.argv.slice(2);
if (cmd !== 'quote' || !file) { console.error('Usage: node operator/goal-start.mjs quote <goal-start-request.json>'); process.exit(1); }
const body = JSON.parse(await readFile(file, 'utf8'));
if (body.action !== 'goal.start' || !body.requestKey || !body.input || body.input.items?.length !== 50 || body.input.output?.format !== 'json') {
  console.error('Refused: expected the site\'s goal.start request with 50 items and JSON output.'); process.exit(2);
}
try {
  const res = await fetch('https://api.imd.fun/requests/quote', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  const text = await res.text();
  console.log(text);
  if (!res.ok) { console.error(`Quote refused: HTTP ${res.status}. Nothing was charged.`); process.exit(2); }
  console.error('Quote saved; nothing charged. Check that the prepared input still has 50 items, JSON output and your projection hash, then pay the order from the owner wallet. Reuse the same requestKey to retry.');
} catch (e) { console.error(`IMD unavailable: ${e.message}. Nothing was charged.`); process.exit(1); }
