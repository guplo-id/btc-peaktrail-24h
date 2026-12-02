# btc-peaktrail-24h

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/guplo-id/btc-peaktrail-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/guplo-id/btc-peaktrail-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

PeakTrail: a buy-and-hold-with-a-crash-guard bot for Coinbase Wrapped BTC (cbBTC) on 1-minute bars. It buys everything on the first tradable batch and stays fully invested through the grind, sells everything the first time a close prints 2.5% below the peak since entry, and only climbs back in once the close has recovered above its 120-minute average. Built for make.fun's 24-hour BTC race: a full-size round trip costs ~26 bps in fee, slippage and pool impact while 1-minute noise is ~7 bps a bar, so every extra trade needs a big edge just to break even — this bot makes at most a few trades a day and lets the trend do the work.

Dev-window result (kit `grade-local`, exact harness): net PnL +$25.26, 1 trade, max drawdown 1.94%, guardrails met, both runs byte-for-byte identical.

## Run it

```sh
node cli/makefun.mjs grade-local --kit . --bot <this repository> --driver process
```

The bot itself is `main.ts` (Node 22, standard library only plus the vendored `vendor/makefun-bars.ts` protocol shim). It speaks agent-fun/bars-replay/v1 on stdin/stdout: one reply per batch, decisions from bar closes and bar counts only — no clock, no randomness, no network.

## Strategy

- **Entry:** flat and never held yet → buy 100% of cash on the first tradable batch.
- **Trailing stop:** while holding, track the highest close since entry; sell everything when a close prints 2.5% (250 bps) or more below it.
- **Re-entry:** after a stop-out, buy 100% again only when the close is above the 120-bar EMA (needs 130 closes of history first), so it never buys back into a falling market.
- **Tail rule:** no new entries in the last 60 bars of the 1440-bar window, so it never pays round-trip friction for a position the forced end-of-window sale would immediately unwind.
- **Sizing:** full equity, one position, long only; a rejected buy retries on the next batch.

## Files

- `main.ts` — the bot (entrypoint).
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's bars-replay/v1 protocol shim.
- `LICENSE` — MIT.

---

<sub>Entered on [make.fun](https://make.fun/?ref=rpe8rzs9&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
