// Token Launch Radar — value model (v1: rankable board, three-way separation)
//
// THE MODEL, in one paragraph. Every protocol that already has a token
// reveals what the market pays for a dollar of TVL in its category:
// ratio = mcap_usd / tvl_usd. We take the MEDIAN of that ratio inside
// each category, computed from the snapshot itself at run time — no
// category multiple is written down in this file, and no protocol name
// is ever special-cased. A pre-token protocol's base value is then
//   base = tvl_usd * medianRatio(its category, or all categories)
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
  age_days: number | null; ratio_used: number; base_usd: number;
  maturity: number; momentum: number; breadth: number; watchlist: boolean;
}
export interface RadarData {
  as_of: string; source: string; floor_usd: number;
  rows: Omit<Row, 'farm_steps'>[]; steps: string[][];
  live: { slug: string; name: string; symbol: string | null; tvl_usd: number; mcap_usd: number | null; ratio: number | null }[];
  aside: { slug: string; name: string; category: string | null; tvl_usd: number; reason: string }[];
  medians: { category: string; ratio: number; samples: number }[];
  global_ratio: number; counts: { protocols: number; pre_token: number; live: number; watchlist: number; aside: number };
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

/** Median mcap/TVL per category, derived from token-bearing rows only. */
export function calibrate(snapshot: Snapshot): { perCategory: Map<string, number>; globalRatio: number; samples: Map<string, number> } {
  const byCat = new Map<string, number[]>(); const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || !p.mcap_usd || p.tvl_usd <= 0) continue;
    const r = p.mcap_usd / p.tvl_usd; if (!(r > 0) || !Number.isFinite(r)) continue;
    all.push(r); const key = p.category ?? 'Uncategorised';
    byCat.set(key, [...(byCat.get(key) ?? []), r]);
  }
  const perCategory = new Map<string, number>(); const samples = new Map<string, number>();
  for (const [k, xs] of byCat) { if (xs.length >= 3) { perCategory.set(k, median(xs)); samples.set(k, xs.length); } }
  return { perCategory, globalRatio: all.length ? median(all) : 0.5, samples };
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
    default: return { act: `use the core ${category ?? 'protocol'} product with real funds, not testnet clicks`, venue: 'the live product', metric: 'active days and real volume' };
  }
}

export function farmSteps(p: Proto, age: number | null): string[] {
  const pb = playbook(p.category); const chain = p.chains[0] ?? 'Ethereum';
  const chainsTxt = p.chains.length > 1 ? `${p.chains.slice(0, 3).join(', ')} (${p.chains.length} chains)` : chain;
  const ageTxt = age === null ? 'an unrecorded start date' : age >= 365 ? `${(age / 365).toFixed(1)} years tokenless` : `${age} days tokenless`;
  const gas = chain === 'Ethereum' ? '$8-$25 in mainnet gas per session' : chain === 'Solana' ? 'under $1 in fees per session' : '$1-$6 in gas per session';
  return [
    `Start on ${chain}: connect one wallet to ${p.name} and ${pb.act} — budget ${gas}, about 20 minutes for the first session.`,
    `Size it to the ${tvlBand(p.tvl_usd)} TVL band (${money(p.tvl_usd)} total): keep $100-$500 working in ${pb.venue} so the position is real but never more than 1% of a week's income.`,
    `Repeat weekly for 6-8 weeks and vary the day and amount; ${p.name} has run ${ageTxt}, so a steady history matters more than one large deposit. Track ${pb.metric} in a simple log.`,
    `Use ${chainsTxt} deliberately: after week two, repeat the same action on a second chain if listed — multi-chain activity is cheap to add (about 10 minutes, one bridge fee) and hard to fake later.`,
    `Watch ${p.name}'s own channels for a points, season or testnet-to-mainnet announcement; if none comes in 8 weeks, cut the position to a $25 dust holding and move the budget to the next row. Total planned cost: gas plus about 2 hours a month.`,
  ];
}

export function buildBoard(snapshot: Snapshot): { rows: Row[]; data: RadarData } {
  const { perCategory, globalRatio, samples } = calibrate(snapshot);
  const watch = new Set(snapshot.watchlist);
  const aside = snapshot.protocols.filter(isPreToken)
    .map((p) => ({ p, reason: setAsideReason(p) }))
    .filter((x) => x.reason !== null)
    .map(({ p, reason }) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: reason! }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd);
  const scored = snapshot.protocols.filter((p) => isPreToken(p) && setAsideReason(p) === null).map((p) => {
    const ratio = perCategory.get(p.category ?? 'Uncategorised') ?? globalRatio;
    const v = implied(p, snapshot.as_of, ratio);
    return { p, ratio, ...v };
  }).sort((a, b) => b.value - a.value || (a.p.slug < b.p.slug ? -1 : 1));
  const rows: Row[] = scored.map((s, i) => ({
    slug: s.p.slug, name: s.p.name, rank: i + 1, implied_value_usd: s.value,
    farm_steps: farmSteps(s.p, s.age), category: s.p.category, chains: s.p.chains,
    tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, age_days: s.age, ratio_used: s.ratio,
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
    medians: [...perCategory.entries()].map(([category, ratio]) => ({ category, ratio, samples: samples.get(category) ?? 0 })).sort((a, b) => b.samples - a.samples),
    global_ratio: globalRatio,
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
