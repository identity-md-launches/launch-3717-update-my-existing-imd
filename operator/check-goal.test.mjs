// node --test operator/check-goal.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { encodeReport } from '../judging/protocol/index.mjs';
import { checkPanel, parseProduction } from './check-goal.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const fields = { chain: 1, contract: '0xfe324945bf6dd21f293cfadeabf2515a76874055', round: 1, attempt: 1, snapshot: '0x' + '11'.repeat(32), rules: '0x' + '22'.repeat(32), wishes: 12 };
const ids = Array.from({ length: 12 }, (_, i) => i + 1);
// FIXTURE: synthetic scores and agent IDs, labelled as such. Wish 7 and wish 11 tie on purpose.
const score = (j, id) => [id === 7 || id === 11 ? 30 : (j + id * 7) % 41, (j * 3 + id) % 31, id === 7 || id === 11 ? 20 : (j + id) % 31];
function panel(mutate = (x) => x) {
  const submissions = [], files = [], texts = new Map();
  for (let j = 1; j <= 50; j++) {
    const key = `judge-${String(j).padStart(2, '0')}`;
    const text = mutate({ j, text: encodeReport(fields, key, ids.map((id) => score(j, id))) }).text;
    const hash = sha(text), bytes = Buffer.byteLength(text), subHash = sha('sub' + j);
    submissions.push({ hash: subHash, nodeKey: `item_${String(j).padStart(4, '0')}`, attempt: 1, outcome: 'completed', accepted: true, seat: { tokenId: String(j), agentId: String(mutate({ j, agent: 1000 + j }).agent ?? 1000 + j) }, artifacts: [{ name: 'result', hash, bytes }] });
    files.push({ path: `artifacts/goal/items/${key}/result.md`, hash, bytes, submissionHash: subHash });
    texts.set(hash, text);
  }
  return { submissions, files, texts };
}
const run = (p, f = fields) => checkPanel(p.submissions, p.files, p.texts, ids, parseProduction(f, ids));

test('50 valid reports: complete, ranking by summed score, ties by ascending ID', () => {
  const out = run(panel());
  assert.equal(out.complete, true);
  const totals = new Map(ids.map((id) => [id, 0]));
  for (let j = 1; j <= 50; j++) for (const id of ids) totals.set(id, totals.get(id) + score(j, id).reduce((a, b) => a + b));
  const expect = [...totals].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 10).map(([id]) => id);
  assert.deepEqual(out.winners, expect);
  assert.ok(out.winners.indexOf(7) < out.winners.indexOf(11) || !out.winners.includes(11));
});
test('judge-28 shape (fenced JSON in prose) closes the gate, never repaired', () => {
  const out = run(panel((x) => x.j === 28 && x.text ? { text: '# Report\n```json\n' + x.text + '\n```\n' } : x));
  assert.equal(out.complete, false); assert.equal(out.valid, 49);
  assert.equal(out.rows.find((r) => r.taskKey === 'judge-28').status, 'malformed');
});
test('wrong attempt binding, duplicate agent and tampered file are refused', () => {
  assert.equal(run(panel(), { ...fields, attempt: 2 }).valid, 0);
  const dup = run(panel((x) => (x.j === 9 && 'agent' in x ? { agent: 1001 } : x)));
  assert.equal(dup.complete, false); assert.equal(dup.rows.find((r) => r.taskKey === 'judge-09').status, 'duplicate-agent');
  const p = panel(); p.texts.set(p.files[3].hash, p.texts.get(p.files[3].hash).replace('"scores":"', '"scores":"A'));
  assert.equal(run(p).complete, false);
  const miss = panel(); miss.submissions.pop();
  assert.equal(run(miss).valid, 49);
});
test('committed rehearsal 5754615d stays at 49/50 with judge-28 malformed (exit 2)', () => {
  let code = 0, out = '';
  try { out = execFileSync('node', ['operator/check-goal.mjs', 'rehearsal'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch (e) { code = e.status; out = e.stdout.toString(); }
  const r = JSON.parse(out);
  assert.equal(code, 2); assert.equal(r.valid, 49); assert.equal(r.distinctAgents, 50);
  assert.deepEqual(r.rows.filter((x) => x.status !== 'valid').map((x) => x.taskKey), ['judge-28']);
});

test('duplicate seat with a different agent and missing artifact linkage block ranking', () => {
  const p = panel();
  p.submissions[1].seat.tokenId = '1';
  delete p.files[3].submissionHash;
  const r = run(p);
  assert.equal(r.winners, null);
  assert.equal(r.rows[1].status, 'duplicate-seat');
  assert.equal(r.rows[3].status, 'unaccepted');
});
