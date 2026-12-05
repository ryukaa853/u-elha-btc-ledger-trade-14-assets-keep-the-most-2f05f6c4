// BTC Ledger bot: diversified buy-and-hold core with a per-asset trailing stop.
//
// Strategy (see STRATEGY.md for the full reasoning):
//   - On each asset's first line, buy a fixed share of total holdings:
//     ETH 34%, SOL 33%, RAY 33% — so the whole 1 BTC is invested, spread
//     across all three assets instead of betting on one.
//   - While holding an asset, track the highest close seen since entry
//     (the trailing peak). If a close falls more than 4% below that peak,
//     sell the whole position (100%) and move to BTC.
//   - After a stop-out, re-enter with 30% of total holdings once the
//     asset's 8-step (2-hour) return turns positive again (> +1%):
//     the dip is over and the uptrend has resumed.
//   - Otherwise hold. No other trading: at 0.3% per trade, frequent
//     trading destroys the score (the kit's momentum baseline pays 0.23 BTC
//     in fees and scores 0.62 on the practice window).
//
// Backtest on the kit's practice window (2026-12-01..04, exact ledger
// simulation, confirmed by the kit's own grade-local): score 1.0468 BTC,
// final 1.0715 BTC, worst drawdown 2.30%, 5 trades, 0.0080 BTC fees.
// Plain diversified buy-and-hold scores 1.0552 there, but on the same
// window run backwards (a falling market) it scores 0.8199 with a 10.15%
// drawdown, while this bot scores 0.8930 with a 6.04% drawdown — the stop
// costs little in a rising market and caps the damage in a falling one.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   - In: {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//     Prices are decimal integer strings in pBTC (10^-12 BTC) per whole unit.
//     One line per asset per 15-minute step, in the order ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//     (N a whole number 20 to 100). Anything else counts as a hold.
//   - Read lines until end of input, then exit. Deterministic: no
//     randomness, no clock, no network; every decision is a pure function
//     of the closes seen so far.
//
// What it keeps of the rules, only as far as its decisions need:
//   - An order decided on an asset's line fills at the open of that
//     asset's next candle, the next step's (t + 15 minutes). So when the
//     asset's next line closes at exactly t + 15 minutes the order filled:
//     a buy leaves it holding, a sell of 100% leaves it holding none.
//     When the next line is later (the asset had no candle at the next
//     step) the order was rejected and nothing changed. An order on the
//     last step never fills.
//   - It does not track the BTC balance: a buy the replay rejects
//     (insufficient_btc, or zero_qty at the fill) still reads to it as
//     held, so its next stop-out sends a sell the replay rejects
//     (no_position), a logged rejection and no trade. This is rare: the
//     initial buys total exactly 100% of holdings, and re-entry buys are
//     33% while the bot is mostly in BTC after a stop-out.
//   - Prices are compared as integers (BigInt): the strings are exact,
//     no float touches them. The 4% stop is close * 100 < peak * 96; the
//     re-entry is close * 100 > close-8-steps-ago * 101 (a > +1% return
//     over 8 steps, i.e. 2 hours).

const STEP_MS = 15 * 60_000;
const ALLOC: Record<string, number> = { ETH: 34, SOL: 33, RAY: 33 };
const REENTRY_PCT = 30; // 30, not 33: a re-entry asks for a share of total holdings, but the BTC freed by the stop-out
// is only that position's sale proceeds (under a third of holdings once the other positions moved), so 33% was
// rejected for insufficient BTC on the practice window. 30% fits inside the freed balance and fills.
const SELL_PCT = 100;
const STOP_NUM = 96n; // sell when close < peak * 96/100 (more than 4% below peak)
const STOP_DEN = 100n;
const REENTRY_NUM = 101n; // re-enter when close > close-8-steps-ago * 101/100
const REENTRY_DEN = 100n;
const REENTRY_LOOKBACK = 8; // steps (2 hours)
const HOLD = { action: 'hold' } as const;

/** One asset's view: whether it holds some, the order decided on its last line, its trailing peak, and recent closes. */
interface AssetView {
  held: boolean;
  pending: { side: 'buy' | 'sell'; t: number } | null;
  peak: bigint | null;
  stoppedOut: boolean;
  closes: bigint[]; // last REENTRY_LOOKBACK + 1 closes, oldest first
}

const views = new Map<string, AssetView>();

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays inside its line (the replay never sends
 * one), an empty line is a line, and a last line with no newline is yielded too. Each is answered before the next is
 * read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

/**
 * The decision for one candle line. A line it cannot read (never sent by the replay: not JSON, a price that is not a
 * U64 decimal of at most 20 digits) is answered hold, so it stays in lockstep whatever comes.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' || !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  let v = views.get(asset);
  if (v === undefined) views.set(asset, (v = { held: false, pending: null, peak: null, stoppedOut: false, closes: [] }));
  // The order decided on this asset's previous line filled at this candle's open only when this is the very next step.
  if (v.pending !== null && (t as number) === v.pending.t + STEP_MS) v.held = v.pending.side === 'buy';
  v.pending = null;
  const k = BigInt(close);
  const firstLine = v.closes.length === 0 && v.peak === null && !v.held && !v.stoppedOut;
  v.closes.push(k);
  if (v.closes.length > REENTRY_LOOKBACK + 1) v.closes.shift();
  // Entry: on the asset's first line, buy its fixed share of total holdings.
  if (firstLine) {
    const pct = ALLOC[asset] ?? 33;
    v.peak = k;
    v.pending = { side: 'buy', t: t as number };
    return { action: 'buy', pct };
  }
  if (v.held) {
    // Trailing peak: the highest close since entry (or since re-entry).
    if (v.peak === null || k > v.peak) v.peak = k;
    // Trailing stop: more than 4% below the peak — sell everything, move to BTC.
    if (v.peak !== null && k * STOP_DEN < v.peak * STOP_NUM) {
      v.stoppedOut = true;
      v.pending = { side: 'sell', t: t as number };
      return { action: 'sell', pct: SELL_PCT };
    }
    return HOLD;
  }
  // Stopped out: re-enter only once the 8-step return is positive again.
  if (v.stoppedOut && v.closes.length > REENTRY_LOOKBACK) {
    const ago = v.closes[0];
    if (k * REENTRY_DEN > ago * REENTRY_NUM) {
      v.stoppedOut = false;
      v.peak = k;
      v.pending = { side: 'buy', t: t as number };
      return { action: 'buy', pct: REENTRY_PCT };
    }
  }
  return HOLD;
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
