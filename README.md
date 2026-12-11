# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/clockcrockwork/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/clockcrockwork/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
![Node](https://img.shields.io/badge/node-22-green)
![License](https://img.shields.io/badge/license-MIT-blue)

An entry for the make.fun bounty **[Build the best token launch radar](https://make.fun/bounty/token-radar-01)**.

The radar scans the sealed DefiLlama snapshot (758 protocols), separates out the
416 whose token already trades and the 144 that are wrapped, bridged, versioned
or exchange products of one, and ranks the remaining **198 pre-token protocols**
by an implied launch value — with a concrete farm plan for every row.

## The model

No multiple is hardcoded and no protocol name is special-cased. Traded protocols
with usable market caps reveal what the market pays for a dollar of TVL
(`mcap / TVL`); the program winsorises those snapshot ratios at their 5th/95th
percentiles, fits **log(mcap/TVL) against log(TVL)** — larger traded protocols
normally carry lower multiples — and adds each category's median residual,
shrunk by an eight-observation prior. Leave-one-out validation is recomputed
at run time and shown beside a flat pooled-multiple baseline. It then values
a pre-token protocol as

```
implied = TVL × size-aware ratio × maturity × momentum × breadth
```

- **maturity** — years operated with no token (log-saturating at five years)
- **momentum** — 7-day TVL change, clamped so one hot week cannot dominate
- **breadth** — number of chains, capped at five extra

Every category on the board has its own playbook. Each six-step, eight-week plan
uses the protocol's chains, TVL-scaled working capital, momentum and tokenless
age, with gas/time budgets, a week-four risk review and a week-eight stop rule.

## Run it

Node 22, standard library only, no network, deterministic (same snapshot, same bytes):

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

This writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` to the output directory. Open `dashboard/index.html` from the
output directory to use the board: sortable columns, category / chain / evidence /
watchlist filters, and a detail view per protocol showing the model's
arithmetic and the full farm plan.

## Layout

- `main.ts` — entry point: snapshot in, board + dashboard + dossier out
- `lib/model.ts` — the value model, calibration, farm-plan generation, gate self-check
- `dashboard/` — the page the judge reads (hand-written HTML/CSS/JS, no framework)
- `screenshots/` — the board, a detail view and a filtered view, captured from the real page
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored per the kit's instructions

MIT licensed — see `LICENSE`.
