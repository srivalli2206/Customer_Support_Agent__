import crypto from 'crypto';
import { db } from './db.ts';
import {
  recallCustomerMemories,
  reflectOnCustomerMemories,
  retainCustomerMemory,
  type RecalledMemoryItem,
} from './hindsightService.ts';
import { generateSupportResponse } from './openrouterService.ts';

export interface CustomerMessageResult {
  customerMessage: Record<string, unknown>;
  assistantMessage: Record<string, unknown>;
  ticket: Record<string, unknown>;
  suggestedAttempt: Record<string, unknown> | null;
  escalation: Record<string, unknown> | null;
  memoryTrace: {
    hindsightAvailable: boolean;
    hindsightError?: string;
    recalledMemories: RecalledMemoryItem[];
    reflectionSummary: string | null;
    retainStatus: 'success' | 'failed';
    retainError?: string;
    avoidedFailedSteps: string[];
  };
}

function createEscalationRecord(params: {
  ticketId: string;
  customerId: string;
  reason: string;
  issueSummary: string;
}): Record<string, unknown> {
  const existing = db
    .prepare("SELECT * FROM escalations WHERE ticket_id = ? AND status != 'Resolved'")
    .get(params.ticketId) as Record<string, unknown> | undefined;

  const attempts = db
    .prepare(`
      SELECT step_title, step_instructions, status, customer_feedback, created_at
      FROM troubleshooting_attempts
      WHERE ticket_id = ? OR customer_id = ?
      ORDER BY created_at ASC
    `)
    .all(params.ticketId, params.customerId);

  const tickets = db
    .prepare('SELECT id, product_name, issue_category, subject, status, created_at FROM tickets WHERE customer_id = ? ORDER BY created_at DESC LIMIT 5')
    .all(params.customerId) as Array<{ id: string; product_name: string; subject: string; status: string }>;

  const historySummary = tickets
    .map((t) => `${t.id}: ${t.product_name} — ${t.subject} [${t.status}]`)
    .join('; ');

  if (existing) {
    db.prepare(`
      UPDATE escalations
      SET reason = ?, issue_summary = ?, attempted_solutions_json = ?, customer_history_summary = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      params.reason,
      params.issueSummary,
      JSON.stringify(attempts),
      historySummary,
      existing.id
    );
    db.prepare("UPDATE tickets SET status = 'Escalated', priority = 'Urgent', updated_at = datetime('now') WHERE id = ?").run(
      params.ticketId
    );
    return db.prepare('SELECT * FROM escalations WHERE id = ?').get(existing.id) as Record<string, unknown>;
  }

  const escId = `ESC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  db.prepare(`
    INSERT INTO escalations (
      id, ticket_id, customer_id, reason, issue_summary,
      attempted_solutions_json, customer_history_summary, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Review')
  `).run(
    escId,
    params.ticketId,
    params.customerId,
    params.reason,
    params.issueSummary,
    JSON.stringify(attempts),
    historySummary
  );

  db.prepare("UPDATE tickets SET status = 'Escalated', priority = 'Urgent', updated_at = datetime('now') WHERE id = ?").run(
    params.ticketId
  );

  return db.prepare('SELECT * FROM escalations WHERE id = ?').get(escId) as Record<string, unknown>;
}

export async function processCustomerMessage(params: {
  customerId: string;
  sessionId: string;
  content: string;
}): Promise<{ ok: true; data: CustomerMessageResult } | { ok: false; statusCode: number; error: string }> {
  const session = db
    .prepare('SELECT * FROM chat_sessions WHERE id = ? AND customer_id = ?')
    .get(params.sessionId, params.customerId) as
    | { id: string; customer_id: string; title: string; status: string; ticket_id: string | null }
    | undefined;

  if (!session) {
    return { ok: false, statusCode: 404, error: 'Chat session not found for this customer.' };
  }
  if (session.status === 'closed') {
    return { ok: false, statusCode: 400, error: 'This chat session is closed. Start a new conversation.' };
  }

  const customer = db
    .prepare('SELECT id, name, email, tier, preferences_json FROM customers WHERE id = ?')
    .get(params.customerId) as {
    id: string;
    name: string;
    email: string;
    tier: string;
    preferences_json: string;
  };

  const products = db
    .prepare('SELECT product_name, sku, category, warranty_status FROM customer_products WHERE customer_id = ?')
    .all(params.customerId) as Array<{
    product_name: string;
    sku: string;
    category: string;
    warranty_status: string;
  }>;

  const conversationHistory = db
    .prepare('SELECT sender, content FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC')
    .all(params.sessionId) as Array<{ sender: string; content: string }>;

  const previousAttempts = db
    .prepare(`
      SELECT product_name, issue_summary, step_title, status, customer_feedback, created_at
      FROM troubleshooting_attempts
      WHERE customer_id = ?
      ORDER BY created_at DESC
      LIMIT 25
    `)
    .all(params.customerId) as Array<{
    product_name: string;
    issue_summary: string;
    step_title: string;
    status: string;
    customer_feedback: string | null;
    created_at: string;
  }>;

  // Step 1: Hindsight RECALL
  const recallResult = await recallCustomerMemories({
    customerId: params.customerId,
    sessionId: params.sessionId,
    query: params.content,
  });

  // Step 2: Optional Hindsight REFLECT when memories exist
  let reflectionSummary: string | null = null;
  if (recallResult.ok && recallResult.results.length > 0) {
    const reflectResult = await reflectOnCustomerMemories({
      customerId: params.customerId,
      sessionId: params.sessionId,
      query: `Summarize recurring complaints, previously failed troubleshooting steps to avoid, any solutions that worked, and preferences relevant to: "${params.content}"`,
      context: `Customer ${params.customerId} returning support conversation`,
    });
    if (reflectResult.ok && reflectResult.text) {
      reflectionSummary = reflectResult.text;
    }
  }

  // Step 3: Call Meta Llama (OpenRouter) with retrieved memories + SQLite attempt outcomes
  const llmResult = await generateSupportResponse({
    customerId: customer.id,
    customerName: customer.name,
    customerPreferences: JSON.parse(customer.preferences_json || '{}'),
    products,
    userMessage: params.content,
    conversationHistory,
    recalledMemories: recallResult.results,
    hindsightAvailable: recallResult.ok,
    hindsightError: recallResult.error,
    reflectionSummary,
    previousAttempts,
  });

  if (!llmResult.ok) {
    return { ok: false, statusCode: 503, error: llmResult.error };
  }

  const ai = llmResult.data;

  // Step 4: Save Customer Message & Ensure Ticket Exists in SQLite
  const customerMsgId = `MSG-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO chat_messages (id, session_id, customer_id, sender, content)
    VALUES (?, ?, ?, 'customer', ?)
  `).run(customerMsgId, params.sessionId, params.customerId, params.content);

  let ticketId = session.ticket_id;
  if (!ticketId) {
    // Check if there's an existing unresolved/escalated ticket for the same product/category
    const matchingPriorTicket = db
      .prepare(`
        SELECT id, recurrence_count FROM tickets
        WHERE customer_id = ? AND product_name = ? AND status IN ('New', 'In Progress', 'Unresolved', 'Escalated')
        ORDER BY updated_at DESC LIMIT 1
      `)
      .get(params.customerId, ai.detectedProduct) as
      | { id: string; recurrence_count: number }
      | undefined;

    ticketId = `TKT-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const recurrenceCount = matchingPriorTicket ? matchingPriorTicket.recurrence_count + 1 : 1;
    db.prepare(`
      INSERT INTO tickets (
        id, customer_id, product_name, issue_category, subject,
        status, priority, recurrence_count, memory_summary
      ) VALUES (?, ?, ?, ?, ?, 'In Progress', ?, ?, ?)
    `).run(
      ticketId,
      params.customerId,
      ai.detectedProduct,
      ai.issueCategory,
      params.content.slice(0, 100),
      recurrenceCount > 1 || ai.isHardwareHazard ? 'High' : 'Medium',
      recurrenceCount,
      reflectionSummary || (recallResult.results[0]?.text ?? null)
    );

    db.prepare('UPDATE chat_sessions SET ticket_id = ?, title = ?, updated_at = datetime(\'now\') WHERE id = ?').run(
      ticketId,
      `${ai.detectedProduct}: ${ai.issueCategory}`,
      params.sessionId
    );
  } else {
    db.prepare("UPDATE tickets SET updated_at = datetime('now') WHERE id = ?").run(ticketId);
    db.prepare("UPDATE chat_sessions SET updated_at = datetime('now') WHERE id = ?").run(params.sessionId);
  }

  // Step 5: Save Assistant Message
  const assistantMsgId = `MSG-${crypto.randomUUID().slice(0, 8)}`;
  const failedTitles = previousAttempts
    .filter((a) => a.status === 'failed')
    .map((a) => a.step_title);
  const avoidedList = Array.from(new Set([...ai.avoidedFailedSteps, ...failedTitles]));

  db.prepare(`
    INSERT INTO chat_messages (
      id, session_id, customer_id, sender, content,
      recalled_memories_json, reflection_summary, memory_status,
      memory_error, avoided_steps_json, model_used
    ) VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?, ?, ?, ?)
  `).run(
    assistantMsgId,
    params.sessionId,
    params.customerId,
    ai.reply,
    JSON.stringify(recallResult.results),
    reflectionSummary,
    recallResult.ok ? 'available' : 'unavailable',
    recallResult.error || null,
    JSON.stringify(avoidedList),
    ai.modelUsed
  );

  // Step 6: Save Suggested Troubleshooting Attempt (if any)
  let suggestedAttempt: Record<string, unknown> | null = null;
  if (ai.suggestedStep) {
    const attemptId = `ATT-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO troubleshooting_attempts (
        id, ticket_id, session_id, message_id, customer_id,
        product_name, issue_summary, step_title, step_instructions, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'suggested')
    `).run(
      attemptId,
      ticketId,
      params.sessionId,
      assistantMsgId,
      params.customerId,
      ai.detectedProduct,
      ai.issueCategory,
      ai.suggestedStep.title,
      ai.suggestedStep.instructions
    );
    suggestedAttempt = db
      .prepare('SELECT * FROM troubleshooting_attempts WHERE id = ?')
      .get(attemptId) as Record<string, unknown>;
  }

  // Step 7: Check for Escalation (>= 2 failed attempts or hazard or LLM requested escalation)
  const totalFailedForIssue = previousAttempts.filter(
    (a) => a.status === 'failed' && a.product_name === ai.detectedProduct
  ).length;
  let escalation: Record<string, unknown> | null = null;
  if (ai.shouldEscalate || ai.isHardwareHazard || totalFailedForIssue >= 2) {
    const escReason =
      ai.escalationReason ||
      (ai.isHardwareHazard
        ? 'Potential hardware/electrical safety hazard reported.'
        : `Repeated troubleshooting failures (${totalFailedForIssue} failed attempts) for ${ai.detectedProduct}.`);
    escalation = createEscalationRecord({
      ticketId,
      customerId: params.customerId,
      reason: escReason,
      issueSummary: `${ai.detectedProduct} (${ai.issueCategory}): ${params.content}`,
    });
  }

  // Step 8: Hindsight RETAIN interaction & suggested troubleshooting step
  const retainLines = [
    `Customer ${params.customerId} (${customer.name}) reported an issue with ${ai.detectedProduct} (${ai.issueCategory}): "${params.content}".`,
  ];
  if (ai.suggestedStep) {
    retainLines.push(
      `SupportMind AI suggested troubleshooting step "${ai.suggestedStep.title}" (status: suggested, outcome pending customer confirmation).`
    );
  }
  if (avoidedList.length > 0) {
    retainLines.push(`Avoided repeating previously failed steps: ${avoidedList.join('; ')}.`);
  }
  if (ai.customerPreferenceDetected) {
    retainLines.push(`Observed customer preference: ${ai.customerPreferenceDetected}.`);
  }
  if (escalation) {
    retainLines.push(`Issue escalated to human specialist: ${escalation.reason}`);
  }

  const retainOutcome = await retainCustomerMemory({
    customerId: params.customerId,
    sessionId: params.sessionId,
    content: retainLines.join(' '),
    context: `Support interaction for ${ai.detectedProduct} (${ai.issueCategory}) in session ${params.sessionId}`,
    tags: ['support_interaction', ai.issueCategory.toLowerCase().replace(/\s+/g, '_')],
    metadata: {
      customer_id: params.customerId,
      ticket_id: ticketId,
      session_id: params.sessionId,
      product: ai.detectedProduct,
    },
  });

  if (suggestedAttempt && retainOutcome.ok) {
    db.prepare('UPDATE troubleshooting_attempts SET retained_to_hindsight = 1 WHERE id = ?').run(
      suggestedAttempt.id
    );
    suggestedAttempt.retained_to_hindsight = 1;
  }

  const customerMessage = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(customerMsgId) as Record<string, unknown>;
  const assistantMessage = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(assistantMsgId) as Record<string, unknown>;
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId) as Record<string, unknown>;

  return {
    ok: true,
    data: {
      customerMessage,
      assistantMessage,
      ticket,
      suggestedAttempt,
      escalation,
      memoryTrace: {
        hindsightAvailable: recallResult.ok,
        hindsightError: recallResult.error,
        recalledMemories: recallResult.results,
        reflectionSummary,
        retainStatus: retainOutcome.ok ? 'success' : 'failed',
        retainError: retainOutcome.error,
        avoidedFailedSteps: avoidedList,
      },
    },
  };
}

export async function recordAttemptFeedback(params: {
  attemptId: string;
  customerId: string;
  outcome: 'succeeded' | 'failed' | 'attempted';
  feedbackNote?: string;
}): Promise<{
  ok: true;
  attempt: Record<string, unknown>;
  ticket: Record<string, unknown>;
  escalation: Record<string, unknown> | null;
  retainStatus: 'success' | 'failed';
  retainError?: string;
} | { ok: false; statusCode: number; error: string }> {
  const attempt = db
    .prepare('SELECT * FROM troubleshooting_attempts WHERE id = ?')
    .get(params.attemptId) as
    | {
        id: string;
        ticket_id: string;
        session_id: string;
        customer_id: string;
        product_name: string;
        issue_summary: string;
        step_title: string;
        step_instructions: string;
        status: string;
      }
    | undefined;

  if (!attempt) {
    return { ok: false, statusCode: 404, error: 'Troubleshooting attempt not found.' };
  }
  if (attempt.customer_id !== params.customerId) {
    return { ok: false, statusCode: 403, error: 'Access denied: cannot update another customer\'s troubleshooting attempt.' };
  }

  const feedbackText =
    params.feedbackNote?.trim() ||
    (params.outcome === 'succeeded'
      ? 'Customer confirmed the troubleshooting step resolved the issue.'
      : params.outcome === 'failed'
        ? 'Customer tried this step, and it did not work.'
        : 'Customer is currently testing this step.');

  db.prepare(`
    UPDATE troubleshooting_attempts
    SET status = ?, customer_feedback = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(params.outcome, feedbackText, params.attemptId);

  if (params.outcome === 'succeeded') {
    db.prepare("UPDATE tickets SET status = 'Resolved', updated_at = datetime('now') WHERE id = ?").run(
      attempt.ticket_id
    );
  } else if (params.outcome === 'failed') {
    db.prepare("UPDATE tickets SET status = 'Unresolved', updated_at = datetime('now') WHERE id = ?").run(
      attempt.ticket_id
    );
  }

  // Check if >= 2 failed attempts now exist for this product & customer -> auto-escalate
  const failedCountRow = db
    .prepare(`
      SELECT COUNT(*) as cnt FROM troubleshooting_attempts
      WHERE customer_id = ? AND product_name = ? AND status = 'failed'
    `)
    .get(params.customerId, attempt.product_name) as { cnt: number };

  let escalation: Record<string, unknown> | null = null;
  if (params.outcome === 'failed' && failedCountRow.cnt >= 2) {
    escalation = createEscalationRecord({
      ticketId: attempt.ticket_id,
      customerId: params.customerId,
      reason: `Repeated troubleshooting failures (${failedCountRow.cnt} confirmed failed solutions) for ${attempt.product_name}.`,
      issueSummary: `${attempt.product_name} (${attempt.issue_summary}) remains unresolved after multiple troubleshooting steps.`,
    });
  }

  // Hindsight RETAIN confirmed outcome!
  const outcomeSentence =
    params.outcome === 'succeeded'
      ? `CONFIRMED SUCCESSFUL SOLUTION for Customer ${params.customerId}: Troubleshooting step "${attempt.step_title}" for ${attempt.product_name} (${attempt.issue_summary}) WORKED and resolved the problem. Customer note: "${feedbackText}".`
      : params.outcome === 'failed'
        ? `CONFIRMED FAILED SOLUTION (DO NOT REPEAT) for Customer ${params.customerId}: Troubleshooting step "${attempt.step_title}" for ${attempt.product_name} (${attempt.issue_summary}) DID NOT WORK. The issue remains unresolved. Customer note: "${feedbackText}".`
        : `ATTEMPTED SOLUTION for Customer ${params.customerId}: Customer is testing "${attempt.step_title}" for ${attempt.product_name}.`;

  const retainRes = await retainCustomerMemory({
    customerId: params.customerId,
    sessionId: attempt.session_id,
    content: outcomeSentence,
    context: `Customer feedback outcome (${params.outcome}) for ${attempt.product_name}`,
    tags: ['troubleshooting_outcome', params.outcome, attempt.product_name.toLowerCase().replace(/\s+/g, '_')],
    metadata: {
      customer_id: params.customerId,
      ticket_id: attempt.ticket_id,
      attempt_id: attempt.id,
      outcome: params.outcome,
    },
  });

  if (retainRes.ok) {
    db.prepare('UPDATE troubleshooting_attempts SET retained_to_hindsight = 1 WHERE id = ?').run(
      attempt.id
    );
  }

  const updatedAttempt = db
    .prepare('SELECT * FROM troubleshooting_attempts WHERE id = ?')
    .get(params.attemptId) as Record<string, unknown>;
  const updatedTicket = db
    .prepare('SELECT * FROM tickets WHERE id = ?')
    .get(attempt.ticket_id) as Record<string, unknown>;

  return {
    ok: true,
    attempt: updatedAttempt,
    ticket: updatedTicket,
    escalation,
    retainStatus: retainRes.ok ? 'success' : 'failed',
    retainError: retainRes.error,
  };
}
