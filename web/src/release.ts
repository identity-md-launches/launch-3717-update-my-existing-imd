// What this site lets a wallet send. Every write goes through simulate -> explicit review in the
// connected wallet -> receipt. The site never opens sales or sets judging terms: those owner calls
// stay disabled until the judging integration (production oracle signer, Goal admission, 50-agent
// reports and verdict verification) is verified, which this release cannot establish.
const enabledActions = new Set(["buy", "claim", "startAttempt", "bindGoal", "voidExpiredAttempt"]);
/** Owner calls the contract has but this site deliberately does not offer. */
export const WITHHELD_ACTIONS = ["setJudgingTerms", "openSales", "settle"] as const;

export const JUDGING_PENDING =
  "Judging integration is pending: no production oracle signer is configured (oracleSigner is the zero address), so sales cannot open and no verdict can settle.";

export function canDispatch(functionName: string, fixture = false): boolean {
  return !fixture && enabledActions.has(functionName);
}
