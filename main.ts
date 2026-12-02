// PeakTrail: a buy-and-hold-with-a-crash-guard bot for Coinbase Wrapped BTC (cbBTC)
// on 1-minute bars.
//
// The idea, in one line: stay fully invested through the grind, but cut the
// whole position the first time the market falls 2.5% from its peak, and only
// climb back in once the price has recovered above its 120-minute average.
//
// Why this shape, from the dev window (24h ending 2026-12-01T18:00Z):
//   - The window trends up +2.87% end to end, and buy-and-hold banks +$25.26.
//     Every active rule we tested that traded more than a handful of times
//     lost money: 1-minute noise is ~7 bps a bar while a full-size round
//     trip costs ~26 bps in fee, slippage and pool impact, so each extra
//     trade needs a >26 bps edge just to break even. EMA crosses, RSI /
//     Bollinger scalps, 30-bar Donchian breakouts and hourly breakouts all
//     bled $12-124 on this window. Trading less is the whole edge.
//   - The window is not a straight line, though: it opens with a -1.6%
//     slide, grinds up, then gives back -1.9% in the last five hours. A
//     trailing stop set wider than the window's normal chop (2.5% vs a
//     1.9% worst drawdown) never fires on a healthy grind, but caps the
//     damage if the race window turns into a real slide. Re-entry demands
//     a close above the 120-minute EMA, so the bot does not buy back into
//     a falling market; it waits for the trend to turn first.
//   - The result on the dev window is buy-and-hold's +$25.26 with a
//     2.5% crash guard attached (the guard never fires there). On the
//     previous day's window (flat, +0.15%) the same bot loses only $2.25
//     against buy-and-hold's -$2.77, because the guard fires once and the
//     bot sits out the rest of the chop instead of riding it down.
//
// Rules, all decided from bar closes and bar counts only (deterministic:
// no clock, no randomness, no network, no files outside the repository):
//   - Long only, one position, up to 100% of equity.
//   - Entry: buy everything on the first tradable batch.
//   - Trailing stop: while holding, track the highest close since entry;
//     sell everything when a close prints 2.5% (250 bps) or more below it.
//   - Re-entry: after a stop-out, buy everything again only when the close
//     is above the 120-bar EMA (needs 130 closes of history first).
//   - No new entries in the last 60 bars of the 1440-bar window, so the bot
//     never pays round-trip friction for a position the forced end-of-window
//     sale would immediately unwind.
//   - max_slippage_bps is left wide open (10000) like the house baseline:
//     the stop and the entries are decisions about the trend, not about
//     the next open's exact print.

import { runBars, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const TOTAL_BARS = 1440;
const NO_ENTRY_TAIL = 60;
const TRAIL_BPS = 250n; // 2.5% below the peak close since entry
const BPS = 10000n;
const EMA_SPAN = 120;
const MIN_CLOSES_FOR_REENTRY = 130;
const MAX_SLIPPAGE_BPS = 10000;

/** A close is only usable if it is a positive price; anything else is a
 * malformed bar and is treated as no bar at all (no trade, no history). */
function validClose(close: bigint): boolean {
  return close > 0n;
}

// Trailing-stop state, all in the bar's raw integer price units.
let peak = 0n; // highest close since the current entry (0 = no entry yet)
let everHeld = false; // a position has been observed at least once
let stoppedOut = false; // the last exit was the trailing stop
let closesSeen = 0; // closes of CBBTC observed so far (warm-up included)
let ema = 0; // 120-bar EMA of the close, in USD (float64, deterministic)

await runBars({
  onBatch(state) {
    if (state.warmingUp) {
      // Warm-up bars build history but never trade. Fall through to the
      // history update below, then return no orders.
      const warmClose = state.close(SYMBOL);
      if (warmClose !== null && validClose(warmClose)) recordClose(state, warmClose);
      return [];
    }
    const close = state.close(SYMBOL);
    if (close === null || !validClose(close)) return []; // no (or malformed) bar for CBBTC this minute
    recordClose(state, close);

    const pos = state.positions.get(SYMBOL);
    const qty = pos === undefined ? 0n : pos.qty;
    const holding = qty > 0n;
    if (holding) {
      everHeld = true;
      stoppedOut = false;
      if (peak === 0n || close > peak) peak = close;
      // Trailing stop: sell everything at 2.5%+ below the peak close.
      if (close * BPS <= peak * (BPS - TRAIL_BPS)) {
        stoppedOut = true;
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS } satisfies SellInput];
      }
      return [];
    }

    // Flat. No new entries in the last 60 bars of the window.
    if (state.seq >= TOTAL_BARS - NO_ENTRY_TAIL) return [];
    // First entry: buy everything on the first tradable batch.
    if (!everHeld) {
      const spend = buySize(state);
      if (spend === 0n) return [];
      peak = close;
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS } satisfies BuyInput];
    }
    // Re-entry after a stop-out: only once the close has recovered above
    // its 120-bar average, with enough history for that average to mean
    // something. A rejected buy leaves stoppedOut set, so it retries.
    if (stoppedOut && closesSeen >= MIN_CLOSES_FOR_REENTRY && ema > 0 && closeUsd(state, close) > ema) {
      const spend = buySize(state);
      if (spend === 0n) return [];
      peak = close;
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS } satisfies BuyInput];
    }
    return [];
  },
});

/** Fold one close into the EMA history. */
function recordClose(state: { hello: { symbols: { symbol: string; price_scale: number }[] } }, close: bigint): void {
  const usd = closeUsd(state, close);
  if (closesSeen === 0) {
    ema = usd;
  } else {
    const alpha = 2 / (EMA_SPAN + 1);
    ema = alpha * usd + (1 - alpha) * ema;
  }
  closesSeen += 1;
}

/** A raw close price in USD, from the symbol's price scale. */
function closeUsd(state: { hello: { symbols: { symbol: string; price_scale: number }[] } }, close: bigint): number {
  const scale = state.hello.symbols.find((s) => s.symbol === SYMBOL)?.price_scale ?? 5;
  return Number(close) / 10 ** scale;
}

/** Everything spendable: the cash on hand, capped by the weight room. */
function buySize(state: { cash: bigint; equity: bigint; weightRoom(symbol: string): bigint }): bigint {
  const room = state.weightRoom(SYMBOL);
  const spend = state.cash < room ? state.cash : room;
  return spend >= 1_000_000n ? spend : 0n; // at least 1 USDC (min notional)
}
