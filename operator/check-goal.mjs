#!/usr/bin/env node
// Validate a 50-item judging Goal before it is bound on-chain (validate-before-bind).
// No dependencies beyond Node 24 and this repository's judging/ modules. It only reads: IMD's public API
// and local files. It never signs, pays or sends a transaction.
//
//   node operator/check-goal.mjs rehearsal
//       Re-checks the committed rehearsal 5754615d evidence (12 synthetic wishes, tree-rehearsal-v1).
//   node operator/check-goal.mjs goal <goal-uuid> --snapshot <snapshot.json> --attempt <n> [--out <file>]
//       Fetches the Goal's IMD records and the 50 raw reports, checks artifact hashes, distinct agents and every
//       report against the attempt context, and ranks by summed scores, ties by ascending wish ID.
//
// Exit codes: 0 = 50 of 50 valid from 50 distinct agents (bindable); 2 = gate closed (do NOT start or bind);
// 1 = usage or unavailable input (IMD or file unreadable: nothing is assumed, nothing is zero).
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TASK_TEMPLATE } from '../judging/protocol/terms.mjs';
import { decodeReport } from '../judging/protocol/index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.imd.fun';
const PANEL = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const pad = (n) => String(n).padStart(2, '0');

/** Strict rehearsal report: the whole file is the JSON object. Fenced JSON in prose is malformed, never repaired. */
export function parseRehearsal(text, taskKey, ids) {
  let v;
  try { v = JSON.parse(text.replace(/^﻿/, '').trim()); } catch {
    return { status: 'malformed', problem: /```(?:json)?\s*\{/.test(text) ? 'fenced JSON inside prose; the file is not a report object' : 'not JSON' };
  }
  const keys = v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().join(',') : '';
  if (keys !== 'schema,scores,task' || v.schema !== 'tree-rehearsal-v1') return { status: 'invalid', problem: 'wrong keys or schema' };
  if (v.task !== taskKey) return { status: 'invalid', problem: `names ${v.task}, expected ${taskKey}` };
  if (!Array.isArray(v.scores)) return { status: 'invalid', problem: 'scores is not an array' };
  const totals = new Map();
  const int = (x, max) => Number.isInteger(x) && x >= 0 && x <= max;
  for (const s of v.scores) {
    if (!s || Object.keys(s).sort().join(',') !== 'id,impact,originality,sincerity') return { status: 'invalid', problem: 'score row has wrong keys' };
    if (!int(s.sincerity, 40) || !int(s.originality, 30) || !int(s.impact, 30)) return { status: 'invalid', problem: `score out of range for wish ${s.id}` };
    if (totals.has(s.id)) return { status: 'invalid', problem: `wish ${s.id} scored twice` };
    totals.set(s.id, s.sincerity + s.originality + s.impact);
  }
  if (ids.some((id) => !totals.has(id)) || totals.size !== ids.length) return { status: 'invalid', problem: 'does not score exactly the snapshot IDs' };
  return { totals };
}

/** Production report: decodeReport() of judging/protocol, bound to chain, contract, round, attempt, snapshot, rules. */
export function parseProduction(fields, ids) {
  return (text, taskKey) => {
    try {
      const triples = decodeReport(text, fields, taskKey);
      return { totals: new Map(ids.map((id, i) => [id, triples[i][0] + triples[i][1] + triples[i][2]])) };
    } catch (e) {
      return { status: e instanceof SyntaxError ? 'malformed' : 'invalid', problem: e.message };
    }
  };
}

/**
 * The 50-seat gate. Agent IDs come from IMD submission records (never from report text). A report counts only as
 * the single "result" artifact of the one accepted submission of its item, with matching SHA-256 and length.
 */
export function checkPanel(submissions, resultFiles, texts, ids, parse) {
  const rows = [];
  const agents = new Map(), seats = new Set();
  for (let item = 1; item <= PANEL; item++) {
    const nodeKey = `item_${String(item).padStart(4, '0')}`, taskKey = `judge-${pad(item)}`;
    const subs = submissions.filter((s) => s.nodeKey === nodeKey);
    const accepted = subs.filter((s) => s.accepted && s.outcome === 'completed');
    const row = { taskKey, agentId: null, status: 'valid', problem: null, hash: null, attempts: subs.map((s) => `${s.attempt}:${s.accepted ? 'accepted' : s.outcome}`).join(' ') };
    const done = (status, problem) => { row.status = status; row.problem = problem; rows.push(row); };
    if (accepted.length !== 1) { done(subs.length ? 'unaccepted' : 'missing', accepted.length > 1 ? 'more than one accepted submission' : 'no accepted submission'); continue; }
    const sub = accepted[0];
    row.agentId = sub.seat?.agentId ?? null;
    if (typeof row.agentId !== 'string' || !/^[1-9][0-9]*$/.test(row.agentId)) { done('invalid', 'submission has no agent seat'); continue; }
    if (agents.has(row.agentId)) { done('duplicate-agent', `agent ${row.agentId} also judged ${agents.get(row.agentId)}`); continue; }
    row.tokenId = sub.seat.tokenId;
    if (typeof row.tokenId !== 'string' || !/^[1-9][0-9]*$/.test(row.tokenId)) { done('invalid', 'missing or malformed seat token ID'); continue; }
    if (seats.has(row.tokenId)) { done('duplicate-seat', 'seat already judged another item'); continue; }
    seats.add(row.tokenId);
    agents.set(row.agentId, taskKey);
    const files = resultFiles.filter((f) => f.path === `artifacts/goal/items/${taskKey}/result.md` || f.path === `artifacts/goal/items/${taskKey}/result.json`);
    const arts = (sub.artifacts ?? []).filter((a) => a.name === 'result');
    if (files.length !== 1 || arts.length !== 1) { done('unaccepted', `${files.length} result files and ${arts.length} result artifacts; exactly one each is required`); continue; }
    const f = files[0];
    row.hash = f.hash;
    if (!sub.hash || f.submissionHash !== sub.hash) { done('unaccepted', 'result file belongs to another submission'); continue; }
    if (arts[0].hash !== f.hash || arts[0].bytes !== f.bytes) { done('unaccepted', 'result file differs from the accepted artifact'); continue; }
    const text = texts.get(f.hash);
    if (text == null) { done('missing', 'raw report unavailable or its SHA-256 did not match'); continue; }
    const parsed = parse(text, taskKey, ids);
    if (parsed.status) { done(parsed.status, parsed.problem); continue; }
    row.totals = parsed.totals;
    rows.push(row);
  }
  const valid = rows.filter((r) => r.status === 'valid').length;
  const distinctAgents = new Set(rows.map((r) => r.agentId).filter(Boolean)).size;
  const complete = valid === PANEL && distinctAgents === PANEL && seats.size === PANEL && ids.length > 0 && ids.every((id, i) => id === i + 1);
  let ranking = null, winners = null;
  if (complete) {
    const sum = new Map(ids.map((id) => [id, 0]));
    for (const r of rows) for (const [id, t] of r.totals) sum.set(id, sum.get(id) + t);
    ranking = [...sum].map(([id, total]) => ({ id, total })).sort((a, b) => b.total - a.total || a.id - b.id);
    winners = ranking.slice(0, Math.min(10, ranking.length)).map((r) => r.id);
  }
  return { valid, distinctAgents, distinctSeats: seats.size, complete, winners, ranking, rows: rows.map(({ totals, ...r }) => r) };
}

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}
async function fetchTexts(files, load) {
  const texts = new Map();
  await Promise.all(files.map(async (f) => {
    try {
      const bytes = await load(f);
      if (bytes.length === f.bytes && sha256(bytes) === f.hash) texts.set(f.hash, new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch { /* stays missing */ }
  }));
  return texts;
}

function report(out, label) {
  const blocking = out.rows.filter((r) => r.status !== 'valid');
  process.stderr.write(`${label}: ${out.valid} of ${PANEL} valid reports, ${out.distinctAgents} distinct agents.\n`);
  for (const r of blocking) process.stderr.write(`  ${r.taskKey} ${r.status}: ${r.problem} (agent ${r.agentId ?? 'unknown'}, attempts ${r.attempts || 'none'})\n`);
  if (out.complete) process.stderr.write(`Winners (summed scores, ties by ascending ID): ${out.winners.join(', ')}\n`);
  else process.stderr.write('GATE CLOSED. Do not start or bind this Goal. Recovery: keep these files, build a new Goal body with a new requestKey and launch a new Goal for the same attempt; nothing on-chain has changed.\n');
}

async function main() {
  const [cmd, id, ...rest] = process.argv.slice(2);
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : undefined; };
  if (cmd === 'rehearsal') {
    const dir = join(ROOT, 'web/public/evidence/rehearsal-5754615d');
    const result = JSON.parse(await readFile(join(dir, 'result.json'), 'utf8'));
    const subs = JSON.parse(await readFile(join(dir, 'submissions.json'), 'utf8'));
    const texts = await fetchTexts(result.files, (f) => readFile(join(dir, 'reports', f.hash)));
    const ids = Array.from({ length: 12 }, (_, i) => i + 1);
    const out = checkPanel(subs.submissions, result.files, texts, ids, parseRehearsal);
    report(out, 'Rehearsal 5754615d-38c2-4b84-8103-8dd3f6caa50c (synthetic, cannot clear a production gate)');
    process.stdout.write(JSON.stringify({ job: '5754615d-38c2-4b84-8103-8dd3f6caa50c', mode: 'rehearsal', ...out }, null, 1) + '\n');
    return out.complete ? 0 : 2;
  }
  if (cmd === 'goal' && UUID.test(id ?? '') && opt('--snapshot') && opt('--attempt')) {
    const snap = JSON.parse(await readFile(opt('--snapshot'), 'utf8'));
    if (snap.schema !== 'imd-tree-snapshot-export-v2') throw new Error('Expected a snapshot exported by the site (imd-tree-snapshot-export-v2)');
    const ids = snap.entries.map((e) => e.id);
    const fields = { chain: snap.chainId, contract: snap.contract, round: 1, attempt: opt('--attempt'), snapshot: snap.onchain.snapshotHash, rules: snap.onchain.rulesHash, wishes: ids.length };
    const [goal, job, result, subs] = await Promise.all([getJson(`${API}/goals/${id}`), getJson(`${API}/jobs/${id}`), getJson(`${API}/jobs/${id}/result`), getJson(`${API}/jobs/${id}/submissions`)]);
    if (goal.jobId !== id || job.id !== id || result.jobId !== id || subs.jobId !== id ||
        job.template !== 'goal' || job.objective !== TASK_TEMPLATE.objective || job.paidBy?.toLowerCase() !== '0x48e4e74fe1d0c14404ceb57b9fec5b21329c6ec9') throw new Error('Goal identity, payer or objective mismatch');
    if (goal.orchestrated !== false || goal.items?.total !== PANEL) throw new Error(`Goal ${id} is not a fixed ${PANEL}-item Goal`);
    const texts = await fetchTexts(result.files, async (f) => new Uint8Array(await (await fetch(`${API}/artifacts/${f.hash}`, { signal: AbortSignal.timeout(30_000) })).arrayBuffer()));
    const out = checkPanel(subs.submissions, result.files, texts, ids, parseProduction(fields, ids));
    report(out, `Goal ${id} (paid by ${job.paidBy})`);
    const doc = JSON.stringify({ goal: id, paidBy: job.paidBy, mode: 'production', attempt: String(fields.attempt), snapshotHash: fields.snapshot, ...out }, null, 1) + '\n';
    if (opt('--out')) await writeFile(opt('--out'), doc); else process.stdout.write(doc);
    return out.complete ? 0 : 2;
  }
  process.stderr.write('Usage: node operator/check-goal.mjs rehearsal | goal <goal-uuid> --snapshot <snapshot.json> --attempt <n> [--out file]\n');
  return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then((code) => { process.exitCode = code; }, (e) => { process.stderr.write(`Unavailable: ${e.message}\n`); process.exitCode = 1; });
}
