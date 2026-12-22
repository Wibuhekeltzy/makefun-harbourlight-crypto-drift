# Harbourlight Crypto Drift

A dip-ladder paper-trading bot for the predicted.gg 24-hour crypto race.

Most race bots chase momentum and eat the drawdown when it snaps back.
Harbourlight does the opposite, quietly: every symbol rests at a small
harbour stake while price sits at or above its 48-hour mean, and the target
weight climbs a ladder as price sags below that mean — full rung at a 6%
sag, tempered on symbols whose hourly volatility is running hot. Rungs are
climbed one small tranche per tick, so size arrives gradually and a single
bad hour cannot dominate the book.

## Risk shape

- Gross exposure capped at 8% of equity; 2.5% maximum per symbol.
- One tick moves at most 0.4% of equity per symbol.
- A symbol 4% below its average entry is cut to zero and rested.
- Long-only, market orders, every race order tagged `mf1.<commit8>.<n>`.

## Files

- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to `/output`.
- `bot.mjs` — the live tick: read account/positions/orders, read hourly
  Coinbase candles, step each symbol one tranche toward its ladder weight.
- `bind.mjs` — places the far-below-touch bind order and writes
  `PREDICTED.json` (handle, order, signed receipt).
- `PREDICTED.json` — bind-by-receipt record for this entry.

The predicted.gg API key is supplied through the environment
(`CT_API_KEY`) and is never committed.
