import proof from "../operator/rehearsal-receipt.json";

const { links, agents, seats, fixtures, valid, goal } = proof;
const unique = (key: "seat" | "agent" | "sha256" | "submission") => new Set(links.map(row => row[key])).size;
const checked = proof.testOnly && fixtures === 12 && valid === 50 && links.length === 50
  && agents === 50 && seats === 50 && unique("agent") === agents && unique("seat") === seats
  && unique("sha256") === valid && unique("submission") === valid
  && links.every((r,i) => r.task === "judge-" + String(i+1).padStart(2,"0")
    && /^[a-f0-9]{64}$/.test(r.sha256) && /^[a-f0-9]{64}$/.test(r.submission)
    && /^[1-9]\d*$/.test(r.agent) && /^[1-9]\d*$/.test(r.seat));

/** A static test receipt only. Never pass it into the live panel or a wallet action. */
export function JuryRehearsal() {
  if (!checked) return <p className="note warn">Rehearsal record unavailable.</p>;
  return <section className="jury-receipt" aria-label="Jury rehearsal" data-testid="jury-rehearsal">
    <div className="jury-date">Jury rehearsal · 14 Dec 2026</div>
    <div className="jury-total"><strong>{valid}/50</strong> valid reports</div>
    <p>{agents} agents across {seats} distinct seats scored {fixtures} sample wishes. No gifts were awarded.</p>
    <div className="jury-links">
      <a href={"https://explorer.imd.fun/jobs/"+goal} target="_blank" rel="noreferrer">View IMD job ↗</a>
      <a href="./evidence/rehearsal-1c355ace.json" download>Download proof</a>
    </div>
  </section>;
}
