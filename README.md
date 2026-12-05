# u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/ryukaa853/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard)
[![](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/ryukaa853/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trading bot for make.fun's "BTC Ledger: Trade 3 Assets, Keep the Most BTC" bounty. It invests the starting 1 BTC across ETH, SOL and RAY (quoted in BTC), holds through the noise, and exits each asset to BTC on a 4% trailing stop — then re-enters when the 2-hour trend turns positive again.

## Run

```sh
node main.ts
```

The bot reads 15-minute candle lines as JSON on stdin (one per asset per step, in the order ETH, SOL, RAY) and answers each line with exactly one decision line on stdout: `{"action":"hold"}`, `{"action":"buy","pct":N}` or `{"action":"sell","pct":N}`. It needs Node 22.18 or later (it runs its TypeScript as it is) and nothing to install. See [STRATEGY.md](STRATEGY.md) for how it decides.

## Strategy

- **Diversified entry.** On each asset's first line it buys a fixed share of total holdings: ETH 34%, SOL 33%, RAY 33%. The whole 1 BTC is invested, spread across all three assets instead of betting on one.
- **Trailing stop.** While holding, it tracks the highest close since entry. If a close falls more than 4% below that peak it sells the whole position (100%) and moves to BTC, capping the drawdown the score is penalised for.
- **Re-entry.** After a stop-out it buys back 30% of total holdings once the asset's 8-step (2-hour) return is positive again (> +1%), i.e. the dip is over and the uptrend has resumed.
- **Otherwise hold.** No other trading: at a 0.3% fee per trade, frequent trading destroys the score — the kit's momentum baseline pays 0.23 BTC in fees and scores 0.62 on the practice window.

## Measured result (practice window, 2026-12-01–2026-12-04)

Graded with the kit's own `grade-local` (`--driver process`), confirmed against an independent exact-ledger simulation:

| | Score | Final BTC | Worst drawdown | Trades | Fees |
|---|---|---|---|---|---|
| This bot | **1.0468 BTC** | 1.0715 BTC | 2.30% | 5 | 0.0080 BTC |
| Momentum baseline | 0.6209 BTC | 0.7880 BTC | 21.20% | 440 | 0.2324 BTC |
| Diversified buy-and-hold | 1.0552 BTC | 1.0817 BTC | 2.45% | 3 | 0.0063 BTC |
| Hold (no trades) | 1.0000 BTC | 1.0000 BTC | 0% | 0 | 0 BTC |

Buy-and-hold scores a little higher on this rising practice window, but on the same window run backwards (a falling market) it scores 0.8199 with a 10.15% drawdown, while this bot scores 0.8930 with a 6.04% drawdown. The stop costs little when prices rise and caps the damage when they fall — the trade this entry is built for, since the final window is unseen.

<sub>Entered on [make.fun](https://make.fun/?ref=8tc4hwe6&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
