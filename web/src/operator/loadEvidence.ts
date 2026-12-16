import { checkPanel, judgeFiles, parseProductionReport, parseRehearsalReport, type PanelCheck, type PanelFile, type ResultFile, type Submission } from "./reports";
import type { AttemptContext } from "./goal";
import { sha256Text } from "./validate";

export async function loadEvidence(base: string | null, result: { files: ResultFile[] }, submissions: { submissions: Submission[] }, ids: number[], ctx: AttemptContext | null): Promise<PanelCheck> {
  const files = new Map<string, PanelFile>();
  await Promise.all([...judgeFiles(result.files)].map(async ([task, f]) => {
    let text: string | null = null;
    try {
      if (!/^[0-9a-f]{64}$/.test(f.hash)) throw new Error("Invalid file hash");
      const res = await fetch(base ? `${base}/reports/${f.hash}` : `https://api.imd.fun/artifacts/${f.hash}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (res.ok && bytes.length === f.bytes && (await sha256Text(bytes)) === f.hash) text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch { text = null; }
    files.set(task, { text, url: `https://api.imd.fun/artifacts/${f.hash}`, hash: f.hash, submissionHash: f.submissionHash ?? null, bytes: f.bytes, duplicate: !!f.duplicate });
  }));
  return checkPanel(submissions.submissions, files, ids, base ? parseRehearsalReport : (t, k, i) => parseProductionReport(t, k, i, ctx));
}
