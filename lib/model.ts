// Token Launch Radar — value model (v2: pooled calibration, complete farm plans)
//
// THE MODEL, in one paragraph. Every protocol that already has a token
// and a usable market cap reveals what the market pays for a dollar of
// TVL: ratio = mcap_usd / tvl_usd. Ratios are winsorised at the traded
// set's own 5th and 95th percentiles, then each category median is
// PARTIALLY POOLED with the global median in log space, with the global
// evidence weighted as eight observations. A category with one traded
// example therefore moves the estimate, but cannot dictate it; a
// category with none uses the global median. This replaced v1's hard
// three-sample threshold after leave-one-out checking on the traded set
// showed the threshold discarded useful evidence and made the label
// "category median" false for fallback rows. No category multiple is
// written down in this file, and no protocol name is special-cased.
// A pre-token protocol's base value is then
//   base = tvl_usd * pooledRatio(its category)
// adjusted by three factors that also come only from its own row:
//   maturity  — how long it has operated with no token (listed_at to
//               the snapshot's as_of date). Longer without a token
//               means a larger, more proven product at launch, but the
//               effect saturates: maturity = 0.75 + 0.45 * ln(1+days)
//               / ln(1+1825), so five tokenless years earn the full
//               1.20 and the first year earns only a part of it.
//   momentum  — change_7d clamped to [-30, +40] percent, applied as
//               1 + clamped/250: a protocol gaining TVL into a launch
//               is worth more than one bleeding it, but one hot week
//               must not dominate five years of TVL.
//   breadth   — 1 + 0.04 * min(chains-1, 5): a launch distributed on
//               several chains reaches more wallets on day one.
// implied_value_usd = round(base * maturity * momentum * breadth),
// at least 1. Rows are sorted by that value, rank 1 first.
//
// SEPARATION (v1). The snapshot's 758 protocols split three ways:
//   live      — a token is recorded (416): the calibration set, never
//               ranked, because their launch already happened.
//   set-aside — no token recorded, but the product is a wrapped,
//               staked or bridged form of a token that already trades,
//               a later version of another protocol, or an exchange's
//               own product (144, identified by the same rule the
//               house used for its watchlist: category, a version
//               marker or wrapped/staked word in the name, or an
//               exchange name first). WBTC is Bitcoin on Ethereum,
//               not a launch waiting to happen, so these are listed
//               with their reason and never ranked either. v0 ranked
//               them and put a bridge product of a traded token at
//               rank 1; that is exactly the confusion this fixes.
//   board     — the remaining 198 pre-token protocols are the ranked
//               radar: every watchlist name (40) plus the early ones
//               below the $50M floor, which is the radar's whole job.

export interface Proto {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: Proto[]; watchlist: string[]; }
export interface Row {
  slug: string; name: string; rank: number; implied_value_usd: number; farm_steps: string[];
  // extra keys the gate allows, used by the dashboard's detail view
  category: string | null; chains: string[]; tvl_usd: number; change_7d: number | null;
  age_days: number | null; ratio_used: number; category_median: number | null;
  calibration_samples: number; base_usd: number;
  maturity: number; momentum: number; breadth: number; watchlist: boolean;
}
export interface RadarData {
  as_of: string; source: string; floor_usd: number;
  rows: Omit<Row, 'farm_steps'>[]; steps: string[][];
  live: { slug: string; name: string; symbol: string | null; tvl_usd: number; mcap_usd: number | null; ratio: number | null }[];
  aside: { slug: string; name: string; category: string | null; tvl_usd: number; reason: string }[];
  medians: { category: string; ratio: number; category_median: number; samples: number }[];
  global_ratio: number; calibration_samples: number;
  counts: { protocols: number; pre_token: number; live: number; watchlist: number; aside: number };
}

const DAY = 86_400_000;
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`); const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((a - b) / DAY));
}
function median(xs: number[]): number {
  const s = [...xs].sort((x, y) => x - y); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
function quantile(xs: number[], p: number): number {
  const s = [...xs].sort((x, y) => x - y); const at = (s.length - 1) * p;
  const lo = Math.floor(at); const hi = Math.ceil(at);
  return lo === hi ? s[lo]! : s[lo]! * (hi - at) + s[hi]! * (at - lo);
}
export function parseSnapshot(text: string): Snapshot {
  const s = JSON.parse(text) as Snapshot;
  if (!Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) throw new Error('snapshot shape');
  return s;
}
const isPreToken = (p: Proto): boolean => p.gecko_id === null && p.symbol === null;

const ASIDE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_FIRST = new Set(['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini']);
/** Why a pre-token protocol is not a launch of its own, or null when it is rankable. Same rule family as the house watchlist's. */
export function setAsideReason(p: Proto): string | null {
  if (p.category && ASIDE_CATEGORIES.has(p.category)) return `${p.category} product of an existing asset`;
  if (/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(p.name)) return 'a later version of another protocol';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'a wrapped or staked form of a traded token';
  const first = p.name.split(/\s+/)[0] ?? '';
  if (EXCHANGE_FIRST.has(first)) return `${first}'s own product, not an independent launch`;
  return null;
}

export interface Calibration { ratio: number; categoryMedian: number; samples: number; }

/**
 * Partially pooled mcap/TVL by category, from traded rows only.
 * The snapshot contains extreme ratios, so observations are first
 * winsorised at the traded set's 5th/95th percentiles. The category
 * median and global median are then combined in log space; the global
 * prior has the weight of eight observations. Categories absent from
 * the traded set are not put in the map and use the global median.
 */
export function calibrate(snapshot: Snapshot): { perCategory: Map<string, Calibration>; globalRatio: number; samples: number } {
  const byCat = new Map<string, number[]>(); const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || !p.mcap_usd || p.tvl_usd <= 0) continue;
    const r = p.mcap_usd / p.tvl_usd; if (!(r > 0) || !Number.isFinite(r)) continue;
    all.push(r); const key = p.category ?? 'Uncategorised';
    byCat.set(key, [...(byCat.get(key) ?? []), r]);
  }
  const globalRatio = all.length ? median(all) : 0.5;
  const lo = all.length ? quantile(all, 0.05) : globalRatio;
  const hi = all.length ? quantile(all, 0.95) : globalRatio;
  const perCategory = new Map<string, Calibration>();
  for (const [k, xs] of byCat) {
    const categoryMedian = median(xs.map((x) => Math.min(hi, Math.max(lo, x))));
    const ratio = Math.exp((xs.length * Math.log(categoryMedian) + 8 * Math.log(globalRatio)) / (xs.length + 8));
    perCategory.set(k, { ratio, categoryMedian, samples: xs.length });
  }
  return { perCategory, globalRatio, samples: all.length };
}

export function implied(p: Proto, asOf: string, ratio: number): { value: number; base: number; maturity: number; momentum: number; breadth: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const base = p.tvl_usd * ratio;
  const maturity = age === null ? 0.9 : 0.75 + 0.45 * (Math.log(1 + age) / Math.log(1 + 1825));
  const chg = p.change_7d === null ? 0 : Math.max(-30, Math.min(40, p.change_7d));
  const momentum = 1 + chg / 250;
  const breadth = 1 + 0.04 * Math.min(Math.max(p.chains.length - 1, 0), 5);
  return { value: Math.max(1, Math.round(base * maturity * momentum * breadth)), base, maturity, momentum, breadth, age };
}

const money = (n: number): string => n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n).toLocaleString('en-US')}`;
const tvlBand = (t: number): string => t >= 1e9 ? 'over $1B' : t >= 1e8 ? '$100M-$1B' : t >= 5e7 ? '$50M-$100M' : t >= 1e7 ? '$10M-$50M' : '$5M-$10M';

/** Category playbooks: the action differs by what the protocol IS. */
function playbook(category: string | null): { act: string; venue: string; metric: string } {
  switch (category) {
    case 'Dexs': return { act: 'swap and add two-sided liquidity in the highest-volume pair', venue: 'the DEX itself', metric: 'swap count, LP days and fee tier' };
    case 'Lending': return { act: 'supply a blue-chip asset, borrow a small amount against it and repay on schedule', venue: 'the lending markets', metric: 'supply days, borrow history and health factor' };
    case 'Bridge': case 'Canonical Bridge': return { act: 'bridge the same asset in both directions on two different days', venue: 'the bridge routes', metric: 'bridge count, distinct routes and volume' };
    case 'Derivatives': return { act: 'open small hedged perpetual positions and hold one overnight', venue: 'the perps venue', metric: 'trading days, open interest share and volume' };
    case 'Yield': case 'Yield Aggregator': return { act: 'deposit into the flagship vault and keep the position through a full harvest cycle', venue: 'the vaults', metric: 'deposit days and vault share' };
    case 'CDP': return { act: 'mint a small amount of the stablecoin against over-collateralised collateral', venue: 'the CDP vaults', metric: 'vault age, minted amount and collateral ratio' };
    case 'Liquid Staking': case 'Staking Pool': return { act: 'stake a small amount and hold the receipt token in the same wallet', venue: 'the staking contract', metric: 'stake days and amount held' };
    case 'RWA': return { act: 'complete onboarding and hold the smallest eligible real-world-asset position', venue: 'the RWA platform', metric: 'holding days and position size' };
    case 'Risk Curators': return { act: 'deposit into one curated vault, read its risk disclosures and the curator\u2019s last reallocation note before depositing', venue: 'the curated vaults', metric: 'vault days, curator notes read and share of the vault' };
    case 'Onchain Capital Allocator': return { act: 'allocate into the flagship strategy and hold it through one full reporting period without switching strategies', venue: 'the allocator\u2019s strategy vaults', metric: 'allocation days and strategy share' };
    case 'Basis Trading': return { act: 'open a small fully hedged basis position, record funding and borrow costs, and close it only after a full funding cycle', venue: 'the basis strategy', metric: 'hedged days, net funding and unwind cost' };
    case 'Chain': return { act: 'bridge in a small balance, make ordinary transfers on separate days and use two live applications rather than only a faucet', venue: 'the chain and its live applications', metric: 'active days, distinct applications and retained balance' };
    case 'Liquidity Manager': return { act: 'deposit into one managed range, leave it through at least one rebalance and compare fees with impermanent loss', venue: 'the managed liquidity vaults', metric: 'LP days, rebalances, fees and impermanent loss' };
    case 'Prediction Market': return { act: 'take small positions in several liquid markets you understand, avoid leveraged conviction bets and hold at least one to resolution', venue: 'the prediction markets', metric: 'markets traded, resolved positions and realised loss' };
    case 'Restaking': return { act: 'restake a small receipt-token position, choose the operator set deliberately and leave it through a full reward period', venue: 'the restaking contracts', metric: 'restaked days, operator set and withdrawal delay' };
    case 'Stablecoin Wrapper': case 'Dual-Token Stablecoin': return { act: 'mint or wrap a small stablecoin balance, use it in one ordinary transfer and redeem part of it to test the exit', venue: 'the stablecoin contracts', metric: 'holding days, mint and redemption costs and peg deviation' };
    case 'CeDeFi': return { act: 'complete the required account checks, fund the smallest useful balance and test both a product action and a withdrawal', venue: 'the CeDeFi account', metric: 'funded days, product actions and withdrawal time' };
    case 'Farm': case 'Leveraged Farming': return { act: 'enter one unleveraged or minimally leveraged pool, harvest once and measure rewards after gas and price movement', venue: 'the farming pools', metric: 'farm days, harvests, gas and net reward' };
    case 'Anchor BTC': case 'Decentralized BTC': return { act: 'mint or acquire the smallest practical BTC-backed balance, verify the redemption path and hold it without leverage', venue: 'the BTC-backed contracts', metric: 'holding days, mint cost and redemption terms' };
    case 'Cross Chain Bridge': return { act: 'send the same asset over two distinct routes on separate days and keep the receipts and settlement times', venue: 'the bridge routes', metric: 'routes used, bridge count, fees and settlement time' };
    case 'Collateral Markets': case 'CDP Manager': return { act: 'open a conservatively collateralised position, make one small adjustment and keep a wide liquidation buffer', venue: 'the collateral vaults', metric: 'vault days, collateral ratio and adjustment history' };
    case 'Payments': case 'Crypto Card Issuer': return { act: 'fund the account, make several ordinary small payments on separate days and test the refund or withdrawal path', venue: 'the payments product', metric: 'payment days, completed payments, fees and retained balance' };
    case 'OTC Marketplace': return { act: 'complete onboarding, request a small quote and trade only if the all-in spread beats a public venue', venue: 'the OTC marketplace', metric: 'quotes, completed trades, spread and settlement time' };
    case 'Governance Incentives': return { act: 'delegate or lock the smallest useful balance, vote in real proposals and stay through a full incentive epoch', venue: 'the governance contracts', metric: 'epochs held, votes cast and incentive received' };
    case 'Insurance': return { act: 'buy the smallest meaningful cover for a position you actually hold and read the exclusions before paying', venue: 'the cover pools', metric: 'cover days, premium, covered amount and claim terms' };
    case 'Uncollateralized Lending': return { act: 'supply only a small test amount, inspect borrower limits and repayment history, and avoid concentrating in one borrower', venue: 'the lending pools', metric: 'supply days, borrower count, repayments and defaults' };
    case 'Interest Rate Derivatives': return { act: 'open one small hedged rate position, record the fixed and floating legs and hold it through a settlement', venue: 'the rate markets', metric: 'settlements, notional, funding and realised cost' };
    case 'Indexes': return { act: 'buy a small index position, check its constituents and fees, and hold it through one rebalance', venue: 'the index products', metric: 'holding days, rebalances, fees and tracking difference' };
    default: return { act: `use the core ${category ?? 'protocol'} product with real funds, not testnet clicks`, venue: 'the live product', metric: 'active days and real volume' };
  }
}

export function farmSteps(p: Proto, age: number | null): string[] {
  const pb = playbook(p.category); const chain = p.chains[0] ?? 'Ethereum';
  const chainsTxt = p.chains.length > 1 ? `${p.chains.slice(0, 3).join(', ')} (${p.chains.length} chains)` : chain;
  const ageTxt = age === null ? 'an unrecorded start date' : age >= 365 ? `${(age / 365).toFixed(1)} years tokenless` : `${age} days tokenless`;
  const gas = chain === 'Ethereum' ? '$8-$25 in mainnet gas per session' : chain === 'Solana' ? 'under $1 in fees per session' : '$1-$6 in gas per session';
  const capital = p.tvl_usd >= 1e9 ? '$300-$750' : p.tvl_usd >= 1e8 ? '$200-$500' : p.tvl_usd >= 5e7 ? '$150-$350' : p.tvl_usd >= 1e7 ? '$75-$250' : '$50-$150';
  const momentumTxt = p.change_7d === null ? 'the snapshot has no 7-day change, so start at the low end' : p.change_7d < -10 ? `TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in seven days, so use the low end until it stabilises` : p.change_7d > 10 ? `TVL rose ${p.change_7d.toFixed(1)}% in seven days, so split entry over two weeks rather than chase it` : `the 7-day TVL change is ${p.change_7d.toFixed(1)}%, so no urgency premium is justified`;
  const second = p.chains.length > 1
    ? `In week three, repeat a smaller version on ${p.chains[1]}; the snapshot lists ${chainsTxt}. Budget one bridge fee plus 15 minutes, and keep the same wallet history rather than creating extra identities.`
    : `The snapshot lists only ${chain}, so do not manufacture breadth: use week three for a second ordinary product action there, budget 15 minutes plus the same session gas, and keep one wallet history.`;
  return [
    `Before funding ${p.name}, spend 15 minutes checking the official contract or account route, withdrawal terms and current fees; then start on ${chain} and ${pb.act}. First session: about 35 minutes and ${gas}.`,
    `Use ${capital} of working capital in ${pb.venue}, sized to the ${tvlBand(p.tvl_usd)} TVL band (${money(p.tvl_usd)} in the snapshot); ${momentumTxt}. This is capital at risk, not a fee budget, and it should be money you can leave untouched for eight weeks.`,
    `Run one genuine session a week for eight weeks, 10-20 minutes each, varying the day and action only when the product gives a reason. ${p.name} has run ${ageTxt}; log ${pb.metric}, gas and the wallet balance after every session.`,
    second,
    `At week four, spend 20 minutes on a risk review: test or price the exit, revoke unused approvals, and stop adding funds if withdrawals, peg, collateral or settlement terms have worsened. Do not use leverage to make the history look larger.`,
    `At week eight, compare total gas, fees and about 3 hours of time with any announced points, season or eligibility rules. If there is still no concrete programme, withdraw to a $25-$50 residual position or exit completely and move the working capital to the next radar row.`,
  ];
}

export function buildBoard(snapshot: Snapshot): { rows: Row[]; data: RadarData } {
  const { perCategory, globalRatio, samples: calibrationSamples } = calibrate(snapshot);
  const watch = new Set(snapshot.watchlist);
  const aside = snapshot.protocols.filter(isPreToken)
    .map((p) => ({ p, reason: setAsideReason(p) }))
    .filter((x) => x.reason !== null)
    .map(({ p, reason }) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: reason! }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd);
  const scored = snapshot.protocols.filter((p) => isPreToken(p) && setAsideReason(p) === null).map((p) => {
    const calibration = perCategory.get(p.category ?? 'Uncategorised');
    const ratio = calibration?.ratio ?? globalRatio;
    const v = implied(p, snapshot.as_of, ratio);
    return { p, ratio, calibration, ...v };
  }).sort((a, b) => b.value - a.value || (a.p.slug < b.p.slug ? -1 : 1));
  const rows: Row[] = scored.map((s, i) => ({
    slug: s.p.slug, name: s.p.name, rank: i + 1, implied_value_usd: s.value,
    farm_steps: farmSteps(s.p, s.age), category: s.p.category, chains: s.p.chains,
    tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, age_days: s.age, ratio_used: s.ratio,
    category_median: s.calibration?.categoryMedian ?? null, calibration_samples: s.calibration?.samples ?? 0,
    base_usd: Math.round(s.base), maturity: s.maturity, momentum: s.momentum, breadth: s.breadth,
    watchlist: watch.has(s.p.slug),
  }));
  const live = snapshot.protocols.filter((p) => !isPreToken(p)).map((p) => ({
    slug: p.slug, name: p.name, symbol: p.symbol, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd,
    ratio: p.mcap_usd && p.tvl_usd > 0 ? p.mcap_usd / p.tvl_usd : null,
  })).sort((a, b) => b.tvl_usd - a.tvl_usd);
  const data: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
    rows: rows.map(({ farm_steps, ...rest }) => rest), steps: rows.map((r) => r.farm_steps),
    live: live.slice(0, 60),
    aside,
    medians: [...perCategory.entries()].map(([category, c]) => ({ category, ratio: c.ratio, category_median: c.categoryMedian, samples: c.samples })).sort((a, b) => b.samples - a.samples || (a.category < b.category ? -1 : 1)),
    global_ratio: globalRatio, calibration_samples: calibrationSamples,
    counts: { protocols: snapshot.protocols.length, pre_token: rows.length, live: live.length, watchlist: snapshot.watchlist.length, aside: aside.length },
  };
  return { rows, data };
}

export function boardIssue(rows: Row[], snapshot: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000) return `rows ${rows.length}`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const [i, r] of rows.entries()) {
    if (r.rank !== i + 1) return `rank at ${i}`;
    if (!slugs.has(r.slug) || seen.has(r.slug)) return `slug ${r.slug}`;
    seen.add(r.slug);
    if (!(r.implied_value_usd > 0)) return `value ${r.slug}`;
    if (i && rows[i - 1]!.implied_value_usd < r.implied_value_usd) return `order at ${i}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `steps ${r.slug}`;
    for (const s of r.farm_steps) { const t = s.trim(); if (t.length < 20 || t.length > 600) return `step length ${r.slug}: ${t.length}`; }
  }
  for (const w of snapshot.watchlist) if (!seen.has(w)) return `watchlist missing ${w}`;
  return null;
}
export function dataScript(data: RadarData): string {
  return `window.RADAR=${JSON.stringify(data)};\n`;
}
