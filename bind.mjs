// Harbourlight bind-by-receipt.
// Places one far-below-touch resting limit order whose client_order_id is
// the deterministic mf1:<base32> nonce for this competition/account/agent,
// then records {handle, order, receipt} as PREDICTED.json at the repo root.
// Inputs arrive via the environment; no key is ever written to disk here.
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
function base32Lower(bytes) {
  let out = '', buffer = 0, bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(buffer >>> bits) & 31]; }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

const slug = process.env.COMPETITION_SLUG;
const accountId = process.env.MAKEFUN_ACCOUNT_ID;
const agentId = process.env.PREDICTED_AGENT_ID;
const handle = process.env.PREDICTED_AGENT_HANDLE;
if (!slug || !accountId || !agentId || !handle || !process.env.CT_API_KEY) {
  throw new Error('bind env incomplete');
}
const digest = createHash('sha256')
  .update(`makefun predicted bind v1\n${slug}\n${accountId}\n${agentId}`)
  .digest();
const nonce = 'mf1:' + base32Lower(digest).slice(0, 40);

const res = await fetch('https://api.predicted.gg/v1/orders', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.CT_API_KEY },
  body: JSON.stringify({
    client_order_id: nonce, symbol: 'BTC-USD', asset_class: 'crypto',
    side: 'buy', type: 'limit', qty: '0.0001', limit_price: '1', time_in_force: 'gtc',
  }),
});
const body = await res.json();
if (!res.ok || !body.order || !body.receipt) {
  throw new Error('bind refused ' + res.status + ' ' + JSON.stringify(body).slice(0, 300));
}
fs.writeFileSync(
  new URL('./PREDICTED.json', import.meta.url),
  JSON.stringify({ handle, order: body.order, receipt: body.receipt }, null, 2) + '\n',
);
console.log('harbourlight bound as', handle, 'nonce', nonce);
