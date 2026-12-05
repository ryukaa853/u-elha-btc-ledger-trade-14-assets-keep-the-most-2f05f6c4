# Strategy

## The game

The bot starts with 1.0 BTC of paper money and trades ETH, SOL and RAY,
each quoted in BTC, on 15-minute candles over a ~3-day window (288 steps).
Every trade costs 0.3%, every trade must be at least 20% of total
holdings, and orders fill at the next candle's open. The score is the
final BTC times one minus the worst drawdown — so both growing the pile
and not giving it back matter, and the drawdown penalty is multiplicative.

## What the data said

I built an exact integer simulation of the ledger (verified: it
reproduces the kit momentum baseline's grade-local result to the pBTC)
and backtested candidate rules on the practice window (2026-12-01–04):

- The momentum baseline (buy 20% on an up candle, sell 100% on a down
  candle) scores **0.6209**: 440 trades, 0.2324 BTC of fees, 21.2%
  drawdown. At 0.3% a trade, flipping on every candle is ruinous.
- Buy-and-hold of a single asset scores 1.0261–1.0689; diversified
  buy-and-hold (ETH 34% / SOL 33% / RAY 33%) scores **1.0552** with a
  2.45% drawdown. In this window every asset rose against BTC, so doing
  nothing after entering wins — but that is one window, and the final
  window is a different three days.
- Active trend rules (EMA crossovers, threshold momentum, rotation)
  scored 0.88–1.03: they all trade too much and give back the trend.

So the design is: keep the buy-and-hold core that wins when prices
rise, and add exactly one piece of protection for when they fall.

## The bot's rules

1. **Diversified entry.** On each asset's first line, buy a fixed share
   of total holdings: ETH 34%, SOL 33%, RAY 33%. The whole 1 BTC is
   invested from the start, spread across all three assets.
2. **Trailing stop.** While holding an asset, track the highest close
   since entry (or re-entry). If a close falls more than **4%** below
   that peak, sell the whole position (100%) and sit in BTC. A 4%
   stop was picked on a small grid (3.5% / 4% / 4.5% / 5%): 4% was the
   best balance between the rising and falling windows.
3. **Re-entry.** After a stop-out, buy back **30%** of total holdings
   once the asset's 8-step (2-hour) return is positive again (> +1%).
   30% and not 33%: a re-entry asks for a share of total holdings, but
   the BTC freed by the stop-out is only that position's sale proceeds,
   so 33% was rejected for insufficient BTC on the practice window.
   30% fits and fills.
4. **Otherwise hold.** No other trading, ever.

## Measured results

Practice window (2026-12-01–04), kit `grade-local`:

| | Score | Final | Drawdown | Trades | Fees |
|---|---|---|---|---|---|
| This bot | **1.0468 BTC** | 1.0715 BTC | 2.30% | 5 | 0.0080 BTC |
| Diversified buy-and-hold | 1.0552 BTC | 1.0817 BTC | 2.45% | 3 | 0.0063 BTC |
| Momentum baseline | 0.6209 BTC | 0.7880 BTC | 21.20% | 440 | 0.2324 BTC |

Same window run backwards (a falling market, a stress test, not a
prediction):

| | Score | Final | Drawdown |
|---|---|---|---|
| This bot | **0.8930 BTC** | 0.9504 BTC | 6.04% |
| Diversified buy-and-hold | 0.8199 BTC | 0.9125 BTC | 10.15% |

The stop costs ~0.9 points in a rising market and saves ~7.3 points
in a falling one. That asymmetry is the whole bet: the final window is
unseen, and the score punishes drawdowns as hard as it rewards gains.

## Implementation notes

- One file, `main.ts`, no imports, no network, no randomness, no clock:
  every decision is a pure function of the closes seen so far, so the
  two grading runs agree line for line.
- Prices are compared as integers (`BigInt`): the 4% stop is
  `close * 100 < peak * 96`, the re-entry is
  `close * 100 > close-8-steps-ago * 101`. No float ever touches a price.
- Fill tracking mirrors the kit baseline: an order fills at the next
  candle's open only when the asset's next line closes exactly 15
  minutes later; a gap means the order was rejected and the position
  is unchanged. A buy the replay rejects still reads as held, which can
  produce one logged rejected sell — rare by construction.
