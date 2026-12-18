const mysql = require('mysql2/promise');
const { JwtService } = require('@nestjs/jwt');

const API_BASE = process.env.MARKETING_SMOKE_API_BASE || 'http://127.0.0.1:3001/api';

if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api$/.test(API_BASE)) {
  throw new Error('Campaign smoke test is restricted to a local API.');
}

async function request(path, token, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_DATABASE || 'inventorypal_email',
  });
  let campaignId = null;

  try {
    const [[user]] = await connection.query(
      'SELECT id, email, role FROM users WHERE isActive = 1 ORDER BY id LIMIT 1',
    );
    const [[template]] = await connection.query(
      "SELECT id FROM marketing_templates WHERE status = 'active' AND currentVersion > 0 ORDER BY id LIMIT 1",
    );
    const [[audience]] = await connection.query(
      "SELECT e.email_domain AS domain, COUNT(*) AS count FROM emails e INNER JOIN marketing_consent_states consent ON consent.emailId = e.id WHERE e.sendEligibility = 'safe_to_send' AND consent.state IN ('consented', 'existing_customer_basis') AND e.email_domain IS NOT NULL GROUP BY e.email_domain ORDER BY count DESC LIMIT 1",
    );
    assert(user, 'No active local user found.');
    assert(template, 'No active published template found.');
    assert(audience, 'No safe local audience found.');

    const token = new JwtService({ secret: process.env.JWT_SECRET }).sign({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    const filter = { emailDomain: audience.domain, customerOnly: false, limit: 3 };

    const providerStatus = await request('/marketing/provider/status', token);
    assert(providerStatus.status === 200, `Provider status failed: ${providerStatus.status}`);
    assert(providerStatus.body.provider === 'ses', 'Unexpected marketing provider.');
    assert(providerStatus.body.mode === 'disabled', 'SES provider is not in disabled mode.');
    assert(providerStatus.body.sendEnabled === false, 'SES sending is unexpectedly enabled.');

    const created = await request('/marketing/campaigns', token, {
      method: 'POST',
      body: JSON.stringify({
        name: `Local smoke ${new Date().toISOString()}`,
        templateId: Number(template.id),
      }),
    });
    assert(created.status === 201, `Campaign create failed: ${created.status}`);
    campaignId = Number(created.body.id);

    const preview = await request(`/marketing/campaigns/${campaignId}/audience/preview`, token, {
      method: 'POST',
      body: JSON.stringify(filter),
    });
    assert(preview.status === 201, `Audience preview failed: ${preview.status}`);
    assert(preview.body.eligible > 0, 'Preview did not find safe recipients.');
    assert(preview.body.snapshotSize <= 3, 'Preview exceeded the requested limit.');

    const snapshot = await request(`/marketing/campaigns/${campaignId}/audience/snapshot`, token, {
      method: 'POST',
      body: JSON.stringify(filter),
    });
    assert(snapshot.status === 201, `Audience snapshot failed: ${snapshot.status}`);
    assert(snapshot.body.snapshotCount === preview.body.snapshotSize, 'Snapshot count differs from preview.');

    const duplicateSnapshot = await request(
      `/marketing/campaigns/${campaignId}/audience/snapshot`,
      token,
      { method: 'POST', body: JSON.stringify(filter) },
    );
    assert(duplicateSnapshot.status === 409, 'A second snapshot was not rejected.');

    const firstDryRun = await request(`/marketing/campaigns/${campaignId}/dry-run`, token, {
      method: 'POST',
      body: '{}',
    });
    assert(firstDryRun.status === 201, `First dry-run failed: ${firstDryRun.status}`);
    assert(firstDryRun.body.provider === 'noop', 'Dry-run used a real provider.');
    assert(firstDryRun.body.delivered === 0, 'Dry-run reported real deliveries.');
    assert(firstDryRun.body.attemptedNow === snapshot.body.snapshotCount, 'Dry-run ledger count is incorrect.');

    const secondDryRun = await request(`/marketing/campaigns/${campaignId}/dry-run`, token, {
      method: 'POST',
      body: '{}',
    });
    assert(secondDryRun.status === 201, `Second dry-run failed: ${secondDryRun.status}`);
    assert(secondDryRun.body.attemptedNow === 0, 'Dry-run idempotency failed.');

    const [[ledger]] = await connection.query(
      'SELECT COUNT(*) AS count FROM marketing_delivery_attempts WHERE campaignId = ?',
      [campaignId],
    );
    assert(Number(ledger.count) === snapshot.body.snapshotCount, 'Delivery audit ledger is incomplete.');

    console.log(JSON.stringify({
      ok: true,
      previewEligible: preview.body.eligible,
      snapshotCount: snapshot.body.snapshotCount,
      simulated: firstDryRun.body.simulated,
      delivered: firstDryRun.body.delivered,
      secondRunNewAttempts: secondDryRun.body.attemptedNow,
      sesMode: providerStatus.body.mode,
      sesSendEnabled: providerStatus.body.sendEnabled,
    }, null, 2));
  } finally {
    if (campaignId) {
      await connection.query('DELETE FROM marketing_campaigns WHERE id = ?', [campaignId]);
    }
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
