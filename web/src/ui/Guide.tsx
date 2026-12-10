// "How it works": the public guide and whitepaper, at #guide. Static text only: it renders without a
// wallet, an RPC or even the deployment manifest. Terms the owner has not set are marked pending;
// live values are on the tree page under Judging and Rules.
import { KINDS, MODEL_CREDIT, NOTICES_URL } from "../config";
import { OrnamentIcon } from "./OrnamentIcon";

const SAMPLE = ["#c8102e", "#9fd3ff", "#e9b949", "#1f8a5f", "#4f9b3a", "#ffb347", "#f2c14e"];
const Pending = ({ children }: { children: React.ReactNode }) => <span className="pending">Pending: {children}</span>;

export function Guide({ onBack }: { onBack: () => void }) {
  return (
    <div className="guide">
      <header className="guide-top">
        <a className="brand" href="#" onClick={(e) => { e.preventDefault(); onBack(); }}>
          <img src="./favicon.svg" width={28} height={28} alt="" />
          <span className="brand-name">IMD Christmas Tree</span>
        </a>
        <button className="btn btn-primary" onClick={onBack}>Back to the tree</button>
      </header>
      <main className="guide-body" id="guide-main">
        <h1>How the tree works</h1>
        <p className="lede">A shared 3D fir with 10,000 ornament slots on Ethereum mainnet. Every ornament you buy carries one paid wish. Up to ten wishes are judged best and share the gift pool equally.</p>
        <p className="callout">Sales are closed while judging is set up. The contract opens sales only after the owner sets verified judging terms and calls <code>openSales()</code>; no production oracle signer is configured yet. Payments are real ETH and there are no refunds.</p>

        <nav aria-label="On this page" className="toc">
          <a href="#g-purpose">Purpose</a><a href="#g-prices">Prices</a><a href="#g-wishes">Paid wishes</a><a href="#g-money">Where payments go</a>
          <a href="#g-referrals">Referrals</a><a href="#g-selection">Judging</a><a href="#g-claims">Claims</a><a href="#g-status">Status</a>
        </nav>

        <h2 id="g-purpose">Purpose</h2>
        <p>The tree is a public, shared decoration. Each ornament is a permanent onchain record: who hung it, which slot, its type, colour and wish. Most of every payment goes to the gift pool, which is shared by the authors of the winning wishes.</p>

        <h2 id="g-prices">Ornaments and prices</h2>
        <p>Seven types, each with a fixed price in ETH. Gas is paid on top of the price.</p>
        <ul className="guide-kinds">
          {KINDS.map((k, i) => <li key={k.kind}><OrnamentIcon kind={k.kind} color={SAMPLE[i]} size={40} /><span>{k.name}</span><span className="num">{k.eth} ETH</span></li>)}
        </ul>
        <p>Every slot from 0 to 9999 holds one ornament. A bought slot cannot be bought again. Purchases close at <strong>2027-01-01 00:00 UTC</strong>.</p>

        <h2 id="g-wishes">Paid wishes</h2>
        <ul>
          <li>Every purchase needs a wish of 1 to 280 bytes, and records exactly one paid wish with its own ID. There is no free entry.</li>
          <li>Buy several ornaments and you have several separate entries. One wallet can hold more than one winning wish.</li>
          <li>Wishes are public and permanent. Do not write private information.</li>
          <li>The ornament type and price do not affect judging. Neither do referrals.</li>
        </ul>

        <h2 id="g-money">Where each payment goes</h2>
        <div className="split" role="img" aria-label="Split of each payment: 60% gifts, 25% referrer, 10% founder, 5% operations">
          <span style={{ flexBasis: "60%" }} className="s-gift">60% gifts</span>
          <span style={{ flexBasis: "25%" }} className="s-ref">25%</span>
          <span style={{ flexBasis: "10%" }} className="s-founder">10%</span>
          <span style={{ flexBasis: "5%" }} className="s-ops" />
        </div>
        <table className="guide-table">
          <thead><tr><th scope="col">Share</th><th scope="col">With an eligible referrer</th><th scope="col">Without one</th></tr></thead>
          <tbody>
            <tr><th scope="row">Gift pool</th><td className="num">60%</td><td className="num">85%</td></tr>
            <tr><th scope="row">Direct referrer</th><td className="num">25%</td><td className="num">0%</td></tr>
            <tr><th scope="row">Founder</th><td className="num">10%</td><td className="num">10%</td></tr>
            <tr><th scope="row">Operations</th><td className="num">5%</td><td className="num">5%</td></tr>
          </tbody>
        </table>
        <p>Founder and operations shares are credited to the contract’s fixed owner and fee beneficiary. No one can withdraw the gift pool or anyone else’s credit. <strong>No refunds:</strong> a purchase is final.</p>

        <h2 id="g-referrals">Referrals</h2>
        <ul>
          <li>Share a link ending in <code>?ref=</code> and your wallet address. A buyer who opens it can keep or remove the referrer before signing.</li>
          <li>A referrer is eligible only if they already own an ornament when the purchase is made, and is not the buyer.</li>
          <li>An eligible referrer is credited 25% of that purchase. Otherwise the 25% stays in the gift pool (85%).</li>
        </ul>

        <h2 id="g-selection">How winners are chosen</h2>
        <ol>
          <li><strong>Snapshot.</strong> After 2027-01-01 00:00 UTC the owner starts one judging attempt. The contract fixes a snapshot of every paid wish.</li>
          <li><strong>Fifty agents.</strong> The owner binds a judging Goal in which 50 distinct, independent agents each score every anonymized wish for sincerity (40), originality (30) and positive impact (30). Scores are averaged; ties go to the lower wish ID. Wallets, spending and referrals are not inputs.</li>
          <li><strong>Verdict verification.</strong> A separate oracle panel checks the 50 reports and the aggregation. More than half of its seats must agree, on top of the frozen minimums, before it signs the winning wish IDs.</li>
          <li><strong>Settlement.</strong> Anyone can deliver the signed verdict. The contract checks it and credits the gift pool to the <strong>min(10, N)</strong> winning wishes, where N is the number of paid wishes, in <strong>equal shares</strong> (leftover wei goes to the lowest IDs).</li>
        </ol>
        <p>If the bind window passes without a Goal, anyone can void the attempt and the owner can start another. The gift pool stays reserved until a valid verdict settles it.</p>

        <h2 id="g-claims">Claims</h2>
        <p>Referral credits and gift shares collect as one claimable balance per wallet. A wallet with several winning wishes receives all its shares together in a single claim.</p>

        <h2 id="g-status">Current status</h2>
        <dl className="facts guide-facts">
          <dt>Contract</dt><dd><span className="mono">0xfe32…4055</span> on Ethereum mainnet</dd>
          <dt>Purchases close</dt><dd>2027-01-01 00:00 UTC</dd>
          <dt>Oracle signer</dt><dd><Pending>not configured</Pending></dd>
          <dt>Judging service</dt><dd><Pending>50-agent pipeline and verdict verification not yet verified</Pending></dd>
          <dt>Sales</dt><dd><Pending>closed until the above are verified</Pending></dd>
        </dl>
        <p>The tree page’s Judging and Rules tabs show live values read from the contract.</p>

        <h2>No guarantees</h2>
        <p>There are no guaranteed earnings, winnings or returns, and nothing here is financial advice.</p>

        <footer className="guide-foot">
          <p>Tree model: <a href={MODEL_CREDIT.url} target="_blank" rel="noreferrer">{MODEL_CREDIT.title} by {MODEL_CREDIT.author}</a>, <a href={MODEL_CREDIT.licenseUrl} target="_blank" rel="noreferrer">{MODEL_CREDIT.license}</a>. <a href={NOTICES_URL}>Asset and software notices</a>.</p>
        </footer>
      </main>
    </div>
  );
}
