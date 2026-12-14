# DESIGN.md: IMD Christmas Tree (V3 mainnet)

Taken from the final source (`web/src/styles.css`, `web/src/App.tsx`, `web/src/ui/*`). The existing site's visual system stays as it was. Earlier releases added the readiness list, the judging request panel, the full-wish summary and a labelled allocation bar. The 14 December release adds the jury rehearsal receipt and the archived 49/50 disclosure. All of them use the same tokens.

## Direction

A night courtyard around a lit 3D fir. The WebGL scene fills the whole viewport and every control floats over it on dark green surfaces with gold accents. The tree stays visible: on phones the panel is a collapsible bottom sheet, and it starts closed.

## Color tokens (`:root`)

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#041611` | Page and canvas background, theme-color |
| `--surface` | `rgba(6, 20, 14, 0.94)` | Panel, sheet, camera bar, gift strip |
| `--surface-solid` | `#07160f` | Sticky panel heading, opaque because text scrolls under it |
| `--surface-2` | `#0c2218` | Cards, active tab |
| `--line` | `#1f4434` | 1px rings, dividers, sheet handle |
| `--text` | `#eef3ee` | Body text, focus ring |
| `--muted` | `#a9bcb0` | Notes, labels, inactive tabs |
| `--emerald` | `#19a874` | Accent green |
| `--gold` | `#f2c14e` | Primary buttons, links, headings in the panel, winner IDs |
| `--gold-press` | `#d9a933` | Primary pressed |
| `--danger` | `#ff8a80` | Errors |
| `--ok` | `#9be3bf` | `.note.ok`, `.ref-line.ok`, the receipt's date line (verified, done) |
| `--warn` | `#ffd28a` | `.warn`, `.stale-note` (pending, blocked) |
| state shades (raw) | `#123226` / `#184130` hover/pressed, `#2f6650` hover border, `#13301f` selected tile, `#4a3608`/`#fff3cf` fixture and judging pills, `#f6cf6d` primary hover | Interaction states, kept as raw values from the original site |

## Typography

- One family: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`. Mono: `ui-monospace, "SF Mono", Menlo, Consolas` at 13px for addresses and hashes, wrapping anywhere.
- Scale: `--fs-s 13px`, `--fs-m 15px` (body, line-height 1.5), `--fs-l 17px`, `--fs-xl 20px`, `--fs-xxl 28px`. The probe measured 3 sizes in repeated use at 390 and 1440.
- Weights: 400 body, 600 labels, tabs and h2/h3, 700 h1 and figures (including the receipt's 50/50 at `--fs-xxl`). No all-caps and no letter-spacing.
- Inputs use 16px so iOS does not zoom on focus. That makes six sizes in all. The 14 Dec probe measured at most 3 sizes in repeated use per width.
- `.num` uses `font-variant-numeric: tabular-nums` for prices, ETH amounts and counts.

## Spacing, radius, elevation

- Spacing comes in steps of 4px: 4/6/8 inside controls, 12/16 between groups, 16px page inset on desktop, 12px plus safe-area insets on phones.
- `--radius: 10px` for buttons and cards. 12px for the strip, camera bar and ornament tiles. 16px for the desktop panel, 18px for the top corners of the phone sheet, 999px for tabs.
- The panel's edge is a 1px ring (`0 0 0 1px var(--line)`) plus one soft shadow, never a border as well. The Hang summary is a section divided by a top rule, not a card inside the panel.

## Components

- **Header (`.top`)**: brand (favicon and h1), the Guide link (ghost button) and the single wallet control (`ConnectSheet`): Connect, then the short address with Disconnect, or "Switch to Ethereum" on another chain.
- **Buttons (`.btn`)**: at least 44px tall, 8×16 padding. Hover is lighter (`#123226`), pressed lighter again (`#184130`), disabled at 60% opacity, and `:focus-visible` shows a 2px `--text` ring offset 2px. `.btn-primary` is gold on `#1a1203`.
- **Connect sheet**: a native `<dialog>` with rows for EIP-6963 wallets, Coinbase Wallet, and the "Open in" wallet links on phones. It closes with ×, Escape or the backdrop. No relay and no project ID.
- **Gift strip (`.strip`)**: the mainnet gift pool in ETH, ornaments out of 10,000, the paid wish count and a round pill ("Sales closed: judging pending", "Sales not opened yet", "Sales open", "Purchases off on this site", "Sales ended: judging pending", "Sales ended: no wishes", "Settled"), derived from the contract read. If the read fails it says "Gift pool unavailable" with Retry, never 0. A read older than 75s is marked stale.
- **Panel (`.panel`)**: a sticky opaque heading with ×, then visitor tabs (Hang, Find, Wishes, Refer, Account) and tool tabs (Judging, Rules & data, Export, Guide, plus Owner only for the owner's wallet). Changing tab scrolls the panel to its top. Tabs are 44px pills; the active tab has a gold underline.
- **Hang**: ornament tiles (7 kinds with prices), colour swatches, choosing a branch on the tree, a required 280-byte wish, the referrer line with eligibility, Advanced (slot and referrer), the summary and Buy. The summary shows the whole wish (`.wish-full`, wraps anywhere, never clamped). Buy explains why it is disabled in the line above it.
- **Wishes / Judging lists (`.wish-list`)**: rows separated by `--line`. Each shows its ID, slot, author link and the wish text with `pre-wrap`. Winners get a gold ID and the label "verified winner".
- **Readiness (`.gates`)**: a dated count of verified checks, then a disclosure with every check, open ones first. Each row has its name, Verified / Not verified / Missing in words as well as colour, and what is missing.
- **Request judging (`JudgingService`)**: says no service is hosted while `serviceUrl` is null. Otherwise it goes from request to fee table to "Approve and pay", which asks for two signatures. The pay button disappears once a payment is sent.
- **Allocation bar (`.split`, `.split-key`)**: an unlabelled bar with a 2px gap between parts, and a legend below with each share in full. A 5% slice cannot hold text on a phone.
- **Guide status**: read from the contract when the Guide opens. Values say "Reading…" or "Unavailable", never 0. Dated release notes sit in their own section, marked as static.
- **Jury rehearsal receipt (`.jury-receipt`, `[data-testid=jury-rehearsal]`)**: a labelled `<section>` on `--surface-2` with a 1px `--line` ring and a 12px radius. It shows a date line in `--ok` (13px/600, "Jury rehearsal · 14 Dec 2026"), the figure "50/50" in `--gold` at `--fs-xxl` 700 with tabular numbers, then "valid reports", one sentence (agents, seats, 12 sample wishes, no gifts awarded) and two 44px links: "View IMD job ↗" (new tab) and "Download proof" (`./evidence/rehearsal-1c355ace.json`). It appears in Judging, under the facts list or under the unavailable notice, and in Operator › Judging evidence. It has no buttons or forms and never feeds the live panel check.
- **Archived test (`<details>` "Earlier test · 49/50 · Archive")**: nested inside Operator › Judging evidence. It loads the bundled 5754615d evidence the first time it is opened, then shows "N of 50 valid reports" and a "Blocked · task · problem" line per failing item (`[data-testid=archive-check]`).
- **Signed result controls**: in Operator › Signed result and settlement, a "Download oracle request" `.btn.wide` (disabled until the bound Goal's 50 reports are verified), a labelled "Oracle request ID" input (no autocorrect), the status `.note`, then "Verify signed result".
- **Owner tab**: the closed-sales reason, a "Launch checklist" with the count of open checks, "After the deadline" guidance and one primary button, "Review steps in Operator". It no longer sends transactions itself.
- **Scene fallback (`.scene-msg`)**: without WebGL it reads "WebGL is unavailable. You can still read wishes and check your account. Enable WebGL to choose a branch and buy an ornament."
- **Status notes**: `.note` (muted, 13px), `.note.err` with `role="alert"` for unavailable reads, and `.note.warn` for the judging-pending phase.
- **Tx card (`.card.tx`)**: walks simulating → confirm in wallet → pending (explorer link) → done (summaries from events) / reverted / cancelled / replaced / error. A pending hash is kept in localStorage and resumed after a reload.

- **Stale data notice (`[data-testid=public-stale]`)**: a `.note.err` with `role="alert"` at the top of the open sheet on every public-data panel (except Wishes, which has its own). It shows the failed read, the retained block and UTC time, says "older snapshot, not current", and has a Refresh link. The footer then says "Older snapshot (latest read failed) at block N".
- **Goal review card (`[data-testid=goal-review]`)**: a `.card` region under Operator › Import operator files. It shows the requestKey, objective, the 50 task keys, projection URL and hash, output, workers, the active attempt and the frozen rubric in a `<details>`, then whether the returned Goal ID is admitted for that request with the fee paid.
- **Precondition lists (`.pre li`)**: `overflow-wrap: anywhere; min-width: 0`, so full addresses and hashes wrap inside the 320px sheet and never scroll it sideways.
- **Owner steps list (`[data-testid=owner-steps]`)**: an `<ol class="steps">` of eight `.step` items in deployed order: freeze terms, open sales, launch Goal, validate 50 reports, startAttempt, bindGoal, settle, claim. Each item shows a bold title, a Done / Ready to review / Blocked state in `.ok` or `.warn`, the ABI signature in `.mono.small` (or "Off-chain step" for the Goal and validation steps), a `.pre` checklist with ✓/✗ plus text so status never depends on colour alone, a `.hint` note, and a full-width `.btn` for contract steps.
- **Judging Goal section (`<details class="advanced">`, "Judging Goal: launch and validate before binding")**: a numbered `.hint` list of the three steps, the "Download projection" `.btn`, a labelled "Projection URL" input, the "Build Goal body" `.btn.wide`, the generated body in `pre.code` with a download button, a labelled "Launched Goal ID" input, then "Fetch IMD records" (`.btn`) and "Check 50 reports" (`.btn.btn-primary`) side by side in `.row-between`. Results use `.note.ok` / `.note.warn`. When the gate fails, a `.note.err` with `role=alert` (`[data-testid=recovery]`) explains the recovery path.

## Responsive behaviour

- **Desktop (>760px)**: the side panel is 400px wide and fixed at the right (top 84px, bottom 16px). It is open by default. The dock (strip and actions) sits bottom-left beside it, and the scene reframes the tree into the space left free.
- **Phones (≤760px)**: the panel starts closed. The first screen is the tree, Connect, the camera bar, the gift strip and "Hang an ornament"/"Find". Opening it gives a bottom sheet of at most 72dvh with a handle, a sticky heading and safe-area padding. The dock hides while it is open, and Escape or × closes it.
- **Phones held sideways (min-width 561px, max-height 500px)**: a 340px side panel instead of the sheet, and the camera views collapse into a "View" menu.
- **≤360px**: tighter header (see the last media block). At 320 the receipt's links wrap onto two lines, and the archive rows wrap anywhere. No horizontal scroll at 320, 390 or 1440 with Operator open (14 Dec check).
- `prefers-reduced-motion: reduce` turns off transitions.
