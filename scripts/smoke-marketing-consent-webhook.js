const { createHmac, randomBytes } = require('crypto');

const endpoint = process.env.MARKETING_CONSENT_SMOKE_ENDPOINT
  || 'http://127.0.0.1:3001/api/marketing/consent/shop-events';
const shopDomain = process.env.MARKETING_CONSENT_SMOKE_SHOP || 'shop.example.com';
const secret = process.env.MARKETING_CONSENT_SMOKE_SECRET;
const email = process.env.MARKETING_CONSENT_SMOKE_EMAIL
  || `mailpal-consent-smoke-${Date.now()}@example.invalid`;

if (!secret || secret.length < 32) {
  throw new Error('MARKETING_CONSENT_SMOKE_SECRET must contain at least 32 characters.');
}

const timestamp = String(Math.floor(Date.now() / 1000));
const nonce = randomBytes(16).toString('hex');
const payload = {
  email,
  action: 'consent_not_granted',
  source: 'checkout',
  sourceEventId: `smoke-${Date.now()}`,
  legalBasis: 'none',
  shopDomain,
  orderReference: `smoke-${Date.now()}`,
  policyVersion: 'smoke-policy-v1',
  noticeText: 'Smoke test only.',
  occurredAt: new Date().toISOString(),
  metadata: { smokeTest: true },
};
const body = JSON.stringify(payload);

function signature(value, requestNonce = nonce) {
  return createHmac('sha256', secret)
    .update(`${timestamp}.${requestNonce}.${value}`)
    .digest('hex');
}

async function send(value, requestNonce, requestSignature) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-mailpal-shop': shopDomain,
      'x-mailpal-timestamp': timestamp,
      'x-mailpal-nonce': requestNonce,
      'x-mailpal-signature': `sha256=${requestSignature}`,
    },
    body: value,
  });
  return { status: response.status, body: await response.text() };
}

async function run() {
  const tamperNonce = randomBytes(16).toString('hex');
  const tampered = await send(
    body.replace('consent_not_granted', 'consent_granted'),
    tamperNonce,
    signature(body, tamperNonce),
  );
  if (tampered.status !== 401) {
    throw new Error(`Tampered body expected 401, received ${tampered.status}: ${tampered.body}`);
  }

  const accepted = await send(body, nonce, signature(body));
  if (![202, 404].includes(accepted.status)) {
    throw new Error(`Signed request expected 202 or business 404, received ${accepted.status}: ${accepted.body}`);
  }

  const replay = await send(body, nonce, signature(body));
  if (replay.status !== 409) {
    throw new Error(`Replay expected 409, received ${replay.status}: ${replay.body}`);
  }

  console.log(JSON.stringify({
    tampered: tampered.status,
    signed: accepted.status,
    replay: replay.status,
    createdConsentEvent: accepted.status === 202,
  }, null, 2));
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
