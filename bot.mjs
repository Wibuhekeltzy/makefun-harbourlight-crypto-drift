// Harbourlight Crypto Drift — a dip-ladder paper-trading bot for predicted.gg.
//
// Idea: instead of chasing breakouts, lean gently into weakness. Each symbol
// gets a target weight that grows as price sags below its own 48-hour mean
// (a ladder: the deeper the dip, the bigger the rung), and shrinks back
// toward a small harbour stake as price recovers to the mean. Rungs are
// climbed one small tranche per tick, never in a single leap, so a falling
// knife is met with patience rather than size.
//
// Risk shape for a manipulation-proof score with heavy downside aversion:
//   * gross exposure never exceeds 8% of equity across all symbols,
//   * no symbol exceeds 2.5% of equity,
//   * one tick moves at most 0.4% of equity per symbol,
//   * a symbol down 4% from its average entry is cut to zero and rested.
// Long-only (the venue's crypto book is cash-only), market orders, every
// race order tagged mf1.<commit8>.<n>. The API key lives in the environment
// (CT_API_KEY) and is never written into this repository.
import fs from 'node:fs';

const API = process.env.PREDICTED_API_URL || 'https://api.predicted.gg';
const KEY = process.env.CT_API_KEY;
const TAG = (process.env.RACE_COMMIT8 || '').toLowerCase();
const STATE_FILE = process.env.BOT_STATE || new URL('./bot-state.json', import.meta.url).pathname;

const WATCH = ['BTC-USD', 'ETH-USD', 'SOL-USD', 'XRP-USD'];
const HARBOUR_STAKE = 0.006;   // resting weight per symbol at/above the mean
const MAX_PER_SYMBOL = 0.025;  // deepest rung
const MAX_GROSS = 0.08;        // whole-book ceiling
const STEP = 0.004;            // largest single-tick move, per symbol
const STOP = 0.04;             // cut a symbol 4% under water

if (!KEY || !/^[0-9a-f]{8}$/.test(TAG)) throw new Error('CT_API_KEY and RACE_COMMIT8 are required');

async function venue(path, init = {}) {
  const res = await fetch(API + path, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY, ...(init.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`venue ${res.status} ${path}: ${text.slice(0, 240)}`);
  return JSON.parse(text);
}

// Hourly closes from Coinbase's public candle feed (the venue sends no
// market data of its own). Returns the last close, the 48h mean, and the
// hourly-return volatility used to temper rung size on wild symbols.
async function readTide(symbol) {
  const res = await fetch(`https://api.exchange.coinbase.com/products/${symbol}/candles?granularity=3600`);
  if (!res.ok) throw new Error(`candles ${symbol} ${res.status}`);
  const rows = (await res.json()).sort((a, b) => a[0] - b[0]).slice(-49);
  const closes = rows.map((c) => c[4]).filter((x) => x > 0);
  const last = closes[closes.length - 1];
  const mean = closes.reduce((s, x) => s + x, 0) / closes.length;
  const rets = closes.slice(1).map((x, i) => Math.log(x / closes[i]));
  const vol = Math.sqrt(rets.reduce((s, r) => s + r * r, 0) / Math.max(1, rets.length));
  return { last, mean, vol };
}

// Ladder weight: harbour stake at the mean, rising linearly with dip depth
// (full rung at a 6% sag), damped when hourly volatility is elevated.
function rungWeight(tide) {
  const sag = Math.max(0, (tide.mean - tide.last) / tide.mean);
  const ladder = HARBOUR_STAKE + (MAX_PER_SYMBOL - HARBOUR_STAKE) * Math.min(1, sag / 0.06);
  const calm = Math.min(1, 0.006 / Math.max(tide.vol, 0.0015));
  return Math.max(HARBOUR_STAKE, ladder * (0.55 + 0.45 * calm));
}

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return { seq: 0 }; }
}

async function tick() {
  const state = readState();
  const [account, posPage, orderPage] = await Promise.all([
    venue('/v1/account'), venue('/v1/positions'), venue('/v1/orders?limit=100'),
  ]);
  const equity = Number(account.equity);
  // Never reuse a tag: resume the counter from the order tape itself.
  for (const o of orderPage.items || []) {
    const m = /^mf1\.[0-9a-f]{8}\.(\d+)$/.exec(o.client_order_id || '');
    if (m) state.seq = Math.max(state.seq, Number(m[1]));
  }
  const held = new Map((posPage.items || []).map((p) => [p.symbol, p]));
  let gross = 0;
  for (const p of held.values()) gross += Math.abs(Number(p.qty) * Number(p.mark_price || p.avg_entry_price || 0));
  console.log(new Date().toISOString(), 'equity', equity.toFixed(2), 'gross', gross.toFixed(2));

  for (const symbol of WATCH) {
    const tide = await readTide(symbol);
    const pos = held.get(symbol);
    const qty = pos ? Number(pos.qty) : 0;
    const entry = pos && pos.avg_entry_price ? Number(pos.avg_entry_price) : null;
    let target = equity * rungWeight(tide);
    if (entry && qty > 0 && (entry - tide.last) / entry > STOP) target = 0;
    const now = qty * tide.last;
    let move = target - now;
    if (move > 0 && gross + move > equity * MAX_GROSS) move = Math.max(0, equity * MAX_GROSS - gross);
    if (Math.abs(move) < equity * 0.0015) {
      console.log(symbol, 'sag', ((tide.mean - tide.last) / tide.mean).toFixed(4), 'hold');
      continue;
    }
    move = Math.sign(move) * Math.min(Math.abs(move), equity * STEP);
    state.seq += 1;
    const order = {
      client_order_id: `mf1.${TAG}.${state.seq}`,
      symbol, asset_class: 'crypto',
      side: move > 0 ? 'buy' : 'sell',
      type: 'market', notional: Math.abs(move).toFixed(2), time_in_force: 'gtc',
    };
    try {
      const ack = await venue('/v1/orders', { method: 'POST', body: JSON.stringify(order) });
      gross += move;
      console.log(symbol, order.side, order.notional, order.client_order_id, ack.order?.status || '');
    } catch (err) {
      console.log(symbol, 'refused:', String(err.message).slice(0, 180));
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify(state));
  }
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
}

await tick();
