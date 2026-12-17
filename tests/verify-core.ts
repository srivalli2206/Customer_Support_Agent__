import assert from 'node:assert/strict';
import { initDatabase, db, resetDemoRecordsForCustomer } from '../src/server/db.ts';
import { createSession, getSessionFromToken } from '../src/server/auth.ts';
import { getCustomerBankId, getHindsightConfig } from '../src/server/hindsightService.ts';
import { getOpenRouterConfig, testOpenRouterConnectivity } from '../src/server/openrouterService.ts';
import { processCustomerMessage, recordAttemptFeedback } from '../src/server/supportEngine.ts';
import crypto from 'node:crypto';

async function runCoreVerification() {
  initDatabase();
  resetDemoRecordsForCustomer('C101');
  resetDemoRecordsForCustomer('C102');

  // 1. Verify demo accounts & session creation
  const c101Session = createSession('customer', 'C101', 'Maya Lin');
  const c102Session = createSession('customer', 'C102', 'David Park');
  assert.equal(getSessionFromToken(c101Session.token)?.customerId, 'C101');
  assert.equal(getSessionFromToken(c102Session.token)?.customerId, 'C102');

  // 2. Verify distinct Hindsight banks per customer
  assert.notEqual(getCustomerBankId('C101'), getCustomerBankId('C102'));

  // 3. Verify OpenRouter config & real connectivity check behavior (Test 10)
  const orCfg = getOpenRouterConfig();
  const orConn = await testOpenRouterConnectivity();
  if (!orCfg.configured) {
    assert.equal(orConn.reachable, false);
    assert.match(orConn.error || '', /OPENROUTER_API_KEY/i);
    console.log('Test 10a (OpenRouter connectivity test fails honestly when OPENROUTER_API_KEY is unset): PASSED');
  } else {
    assert.equal(orConn.reachable, true);
    console.log('Test 10a (Live OpenRouter Meta Llama connectivity test): PASSED');
  }

  const sesId = `SES-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare("INSERT INTO chat_sessions (id, customer_id, title, status) VALUES (?, 'C101', 'Test Chat', 'active')").run(
    sesId
  );

  if (!orCfg.configured && !orCfg.geminiFallbackConfigured) {
    const res = await processCustomerMessage({
      customerId: 'C101',
      sessionId: sesId,
      content: 'My laptop is overheating.',
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.match(res.error, /OPENROUTER_API_KEY/i);
    }
    console.log('Test 10b (LLM unavailable handling): PASSED');
  } else {
    const res = await processCustomerMessage({
      customerId: 'C101',
      sessionId: sesId,
      content: 'My laptop is overheating.',
    });
    if (!res.ok) {
      throw new Error(`processCustomerMessage failed: ${res.error}`);
    }
    assert.equal(res.ok, true);
    console.log('Test 1 (Live LLM chat response): PASSED');
  }

  // 4. Verify Test 9 (Hindsight unavailable behavior) & Test 11 (Escalation after 2 failed attempts)
  const tktId = `TKT-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  db.prepare(`
    INSERT INTO tickets (id, customer_id, product_name, issue_category, subject, status)
    VALUES (?, 'C101', 'AeroBook Pro 16 Laptop', 'Thermal / Overheating', 'Laptop overheating', 'In Progress')
  `).run(tktId);

  const att1 = `ATT-${crypto.randomUUID().slice(0, 8)}`;
  const att2 = `ATT-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO troubleshooting_attempts (id, ticket_id, session_id, customer_id, product_name, issue_summary, step_title, step_instructions, status)
    VALUES (?, ?, ?, 'C101', 'AeroBook Pro 16 Laptop', 'Overheating', 'Clean intake vents', 'Use compressed air on vents', 'suggested')
  `).run(att1, tktId, sesId);
  db.prepare(`
    INSERT INTO troubleshooting_attempts (id, ticket_id, session_id, customer_id, product_name, issue_summary, step_title, step_instructions, status)
    VALUES (?, ?, ?, 'C101', 'AeroBook Pro 16 Laptop', 'Overheating', 'Update thermal firmware', 'Install BIOS 2.4', 'suggested')
  `).run(att2, tktId, sesId);

  // Cross-customer feedback must be blocked (Test 7)
  const crossCustomerFeedback = await recordAttemptFeedback({
    attemptId: att1,
    customerId: 'C102',
    outcome: 'failed',
  });
  assert.equal(crossCustomerFeedback.ok, false);
  if (!crossCustomerFeedback.ok) {
    assert.equal(crossCustomerFeedback.statusCode, 403);
  }
  console.log('Test 7 (Cross-customer feedback isolation): PASSED');

  // First failure -> Unresolved, not escalated yet
  const fb1 = await recordAttemptFeedback({
    attemptId: att1,
    customerId: 'C101',
    outcome: 'failed',
  });
  assert.equal(fb1.ok, true);
  if (fb1.ok) {
    assert.equal(fb1.ticket.status, 'Unresolved');
    assert.equal(fb1.escalation, null);
    if (!getHindsightConfig().configured) {
      assert.equal(fb1.retainStatus, 'failed');
    }
  }
  console.log('Test 2 & Test 9 (Failed outcome & Hindsight unavailable logging): PASSED');

  // Second failure -> Automatic escalation
  const fb2 = await recordAttemptFeedback({
    attemptId: att2,
    customerId: 'C101',
    outcome: 'failed',
  });
  assert.equal(fb2.ok, true);
  if (fb2.ok) {
    assert.equal(fb2.ticket.status, 'Escalated');
    assert.ok(fb2.escalation !== null);
  }
  console.log('Test 11 (Escalation after repeated failures): PASSED');

  // Clean up test rows so C101 starts fresh for interactive demo
  resetDemoRecordsForCustomer('C101');
  resetDemoRecordsForCustomer('C102');
  console.log('All core backend verification checks passed.');
}

runCoreVerification().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
