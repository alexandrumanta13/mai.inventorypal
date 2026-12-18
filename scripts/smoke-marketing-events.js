const mysql = require('mysql2/promise');
const { JwtService } = require('@nestjs/jwt');

const API_BASE = process.env.MARKETING_SMOKE_API_BASE || 'http://127.0.0.1:3001/api';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api$/.test(API_BASE)) {
  throw new Error('Marketing event smoke test is restricted to a local API.');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, token, options = {}) {
  const response = await fetch(path.startsWith('http') ? path : `${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_DATABASE || 'inventorypal_email',
  });
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const email = `marketing-smoke-${suffix}@example.com`;
  const source = `marketing_event_smoke_${suffix}`;
  let emailId = null;
  let campaignId = null;

  try {
    const [[user]] = await connection.query(
      'SELECT id, email, role FROM users WHERE isActive = 1 ORDER BY id LIMIT 1',
    );
    const [[template]] = await connection.query(
      "SELECT id FROM marketing_templates WHERE status = 'active' AND currentVersion > 0 ORDER BY id LIMIT 1",
    );
    assert(user && template, 'Local user or published template missing.');
    const [emailInsert] = await connection.query(`
      INSERT INTO emails (
        email, email_domain, acquisitionSource, acquisitionDate,
        verificationStatus, qualityScore, sendEligibility, createdAt, updatedAt
      ) VALUES (?, 'example.com', ?, UTC_DATE(), 'valid', 90, 'safe_to_send', UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `, [email, source]);
    emailId = Number(emailInsert.insertId);

    const token = new JwtService({ secret: process.env.JWT_SECRET }).sign({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    const created = await request('/marketing/campaigns', token, {
      method: 'POST',
      body: JSON.stringify({ name: `Event smoke ${suffix}`, templateId: Number(template.id) }),
    });
    assert(created.status === 201, `Campaign create failed: ${created.status}`);
    campaignId = Number(created.body.id);

    const snapshot = await request(`/marketing/campaigns/${campaignId}/audience/snapshot`, token, {
      method: 'POST',
      body: JSON.stringify({ acquisitionSource: source, customerOnly: false, limit: 1 }),
    });
    assert(snapshot.status === 201 && snapshot.body.snapshotCount === 1, 'Synthetic snapshot failed.');
    const recipients = await request(`/marketing/campaigns/${campaignId}/recipients`, token);
    const recipient = recipients.body.rows[0];
    assert(recipient?.recipientEmail === email, 'Synthetic recipient was not captured.');

    const delivery = await request('/marketing/events/ingest', token, {
      method: 'POST',
      body: JSON.stringify({
        provider: 'ses',
        providerEventId: `delivery-${suffix}`,
        eventType: 'delivery',
        recipientEmail: email,
        campaignId,
        recipientId: Number(recipient.id),
      }),
    });
    assert(
      delivery.status === 201 && delivery.body.duplicate === false,
      `Delivery event failed: ${delivery.status} ${JSON.stringify(delivery.body)}`,
    );
    const duplicateDelivery = await request('/marketing/events/ingest', token, {
      method: 'POST',
      body: JSON.stringify({
        provider: 'ses',
        providerEventId: `delivery-${suffix}`,
        eventType: 'delivery',
        recipientEmail: email,
        campaignId,
        recipientId: Number(recipient.id),
      }),
    });
    assert(duplicateDelivery.body.duplicate === true, 'Event idempotency failed.');

    const issued = await request('/marketing/unsubscribe/tokens', token, {
      method: 'POST',
      body: JSON.stringify({ recipientId: Number(recipient.id) }),
    });
    assert(issued.status === 201, `Unsubscribe token issue failed: ${issued.status}`);
    const preview = await request(issued.body.oneClickUrl, null);
    assert(preview.status === 200 && preview.body.alreadyUnsubscribed === false, 'GET unsubscribe preview failed.');
    const [[afterPreview]] = await connection.query(
      'SELECT sendEligibility FROM emails WHERE id = ?',
      [emailId],
    );
    assert(afterPreview.sendEligibility === 'safe_to_send', 'GET unsubscribe changed email state.');

    const unsubscribed = await request(issued.body.oneClickUrl, null, { method: 'POST', body: '{}' });
    assert(unsubscribed.status === 200 && unsubscribed.body.unsubscribed === true, 'Unsubscribe POST failed.');
    const repeated = await request(issued.body.oneClickUrl, null, { method: 'POST', body: '{}' });
    assert(repeated.status === 200 && repeated.body.alreadyUnsubscribed === true, 'Repeated unsubscribe was not idempotent.');

    const hardBounce = await request('/marketing/events/ingest', token, {
      method: 'POST',
      body: JSON.stringify({
        provider: 'ses',
        providerEventId: `hard-bounce-${suffix}`,
        eventType: 'bounce',
        bounceType: 'hard',
        recipientEmail: email,
        campaignId,
        recipientId: Number(recipient.id),
      }),
    });
    assert(hardBounce.status === 201, `Hard bounce event failed: ${hardBounce.status}`);

    const [[finalEmail]] = await connection.query(
      'SELECT verificationStatus, sendEligibility, doNotSendReason FROM emails WHERE id = ?',
      [emailId],
    );
    assert(finalEmail.verificationStatus === 'invalid', 'Hard bounce did not mark email invalid.');
    assert(finalEmail.sendEligibility === 'do_not_send', 'Hard bounce did not preserve do-not-send.');
    assert(finalEmail.doNotSendReason === 'bounce_after_unsubscribe', 'Bounce-after-unsubscribe history was lost.');
    const [events] = await connection.query(`
      SELECT eventType, eventSubtype, emailStatusBefore, emailStatusAfter,
             eligibilityBefore, eligibilityAfter, reasonBefore, reasonAfter
      FROM marketing_events WHERE recipientEmail = ? ORDER BY id
    `, [email]);
    assert(events.length === 3, `Expected 3 durable events, found ${events.length}.`);
    assert(events[1].eventType === 'unsubscribe' && events[1].reasonAfter === 'marketing_unsubscribed', 'Unsubscribe transition audit is incomplete.');
    assert(events[2].reasonBefore === 'marketing_unsubscribed' && events[2].reasonAfter === 'bounce_after_unsubscribe', 'Hard-bounce transition audit is incomplete.');

    console.log(JSON.stringify({
      ok: true,
      durableEvents: events.length,
      duplicateDeliverySkipped: duplicateDelivery.body.duplicate,
      getWasReadOnly: afterPreview.sendEligibility === 'safe_to_send',
      repeatedUnsubscribeIdempotent: repeated.body.alreadyUnsubscribed,
      finalState: finalEmail,
    }, null, 2));
  } finally {
    await connection.query('DELETE FROM marketing_events WHERE recipientEmail = ?', [email]);
    await connection.query('DELETE FROM marketing_unsubscribe_tokens WHERE recipientEmail = ?', [email]);
    if (campaignId) await connection.query('DELETE FROM marketing_campaigns WHERE id = ?', [campaignId]);
    if (emailId) await connection.query('DELETE FROM emails WHERE id = ?', [emailId]);
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
