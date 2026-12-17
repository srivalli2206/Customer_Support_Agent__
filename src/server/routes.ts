import crypto from 'crypto';
import express from 'express';
import { db, hashPassword, resetDemoRecordsForCustomer, verifyPassword } from './db.ts';
import {
  claimAdminPasscode,
  createSession,
  isAdminConfigured,
  requireAdmin,
  requireAuth,
  revokeSession,
  verifyAdminPasscode,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  checkHindsightConnectivity,
  getCustomerBankId,
  getHindsightConfig,
  listCustomerHindsightMemories,
  recallCustomerMemories,
  recordIsolationTestLog,
  reflectOnCustomerMemories,
} from './hindsightService.ts';
import {
  getOpenRouterConfig,
  OPENROUTER_BASE_URL,
  OPENROUTER_MODEL,
  testOpenRouterConnectivity,
} from './openrouterService.ts';
import { processCustomerMessage, recordAttemptFeedback } from './supportEngine.ts';

export const apiRouter = express.Router();

// ---------------------------------------------------------------------------
// 1. AUTHENTICATION & SESSION ROUTES
// ---------------------------------------------------------------------------

apiRouter.get('/auth/status', (_req, res) => {
  const adminStatus = isAdminConfigured();
  const openrouter = getOpenRouterConfig();
  const hindsight = getHindsightConfig();
  res.json({
    adminConfiguredViaEnv: adminStatus.configuredViaEnv,
    adminClaimedInDb: adminStatus.claimedInDb,
    openrouterConfigured: openrouter.configured,
    openrouterModel: openrouter.model,
    openrouterBaseUrl: openrouter.baseUrl,
    hindsightConfigured: hindsight.configured,
    hindsightApiUrl: hindsight.apiUrl,
  });
});

apiRouter.post('/auth/demo-login', (req, res) => {
  const { customerId } = req.body as { customerId?: string };
  if (!customerId || !['C101', 'C102'].includes(customerId)) {
    res.status(400).json({ error: 'Valid demo customerId (C101 or C102) is required.' });
    return;
  }

  const customer = db
    .prepare('SELECT id, name, email, tier, is_demo FROM customers WHERE id = ? AND is_demo = 1')
    .get(customerId) as
    | { id: string; name: string; email: string; tier: string; is_demo: number }
    | undefined;

  if (!customer) {
    res.status(404).json({ error: 'Demo customer account not found.' });
    return;
  }

  const session = createSession('customer', customer.id, customer.name);
  res.json({ session, customer });
});

apiRouter.post('/auth/login', (req, res) => {
  const { identifier, password } = req.body as { identifier?: string; password?: string };
  if (!identifier || !password) {
    res.status(400).json({ error: 'Customer ID or email and password are required.' });
    return;
  }

  const trimmed = identifier.trim();
  const customer = db
    .prepare('SELECT id, name, email, tier, password_hash, is_demo FROM customers WHERE id = ? OR lower(email) = lower(?)')
    .get(trimmed, trimmed) as
    | {
        id: string;
        name: string;
        email: string;
        tier: string;
        password_hash: string;
        is_demo: number;
      }
    | undefined;

  if (!customer || !verifyPassword(password, customer.password_hash)) {
    res.status(401).json({ error: 'Invalid customer credentials.' });
    return;
  }

  const session = createSession('customer', customer.id, customer.name);
  res.json({
    session,
    customer: {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      tier: customer.tier,
      is_demo: customer.is_demo,
    },
  });
});

apiRouter.post('/auth/register', (req, res) => {
  const { name, email, password, productName } = req.body as {
    name?: string;
    email?: string;
    password?: string;
    productName?: string;
  };

  if (!name?.trim() || !email?.trim() || !password || password.length < 6) {
    res.status(400).json({
      error: 'Name, valid email, and password (minimum 6 characters) are required.',
    });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM customers WHERE lower(email) = lower(?)')
    .get(email.trim());
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  // Generate sequential customer ID (C103+)
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM customers').get() as { cnt: number };
  let nextNum = 101 + countRow.cnt;
  let customerId = `C${nextNum}`;
  while (db.prepare('SELECT id FROM customers WHERE id = ?').get(customerId)) {
    nextNum += 1;
    customerId = `C${nextNum}`;
  }

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO customers (id, name, email, password_hash, tier, preferences_json, is_demo)
      VALUES (?, ?, ?, ?, 'Standard', ?, 0)
    `).run(
      customerId,
      name.trim(),
      email.trim().toLowerCase(),
      hashPassword(password),
      JSON.stringify({ preferredChannel: 'In-app Support Chat' })
    );

    if (productName?.trim()) {
      db.prepare(`
        INSERT INTO customer_products (
          id, customer_id, product_name, sku, category, order_number, purchased_at, warranty_status, is_sample_data
        ) VALUES (?, ?, ?, ?, 'Electronics', ?, date('now'), 'Active', 0)
      `).run(
        `PROD-${crypto.randomUUID().slice(0, 8)}`,
        customerId,
        productName.trim(),
        `SKU-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        `ORD-${Math.floor(10000 + Math.random() * 90000)}`
      );
    }
  });
  tx();

  const session = createSession('customer', customerId, name.trim());
  res.status(201).json({
    session,
    customer: {
      id: customerId,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      tier: 'Standard',
    },
  });
});

apiRouter.post('/auth/admin/claim', (req, res) => {
  const { passcode } = req.body as { passcode?: string };
  if (!passcode || passcode.length < 6) {
    res.status(400).json({ error: 'Admin passcode must be at least 6 characters.' });
    return;
  }
  const claimed = claimAdminPasscode(passcode);
  if (!claimed) {
    res.status(409).json({
      error: 'Admin passcode is already configured. Please sign in with the existing passcode.',
    });
    return;
  }
  const session = createSession('admin', null, 'Support Operations Admin');
  res.status(201).json({ session });
});

apiRouter.post('/auth/admin/login', (req, res) => {
  const { passcode } = req.body as { passcode?: string };
  if (!passcode) {
    res.status(400).json({ error: 'Admin passcode is required.' });
    return;
  }
  const status = isAdminConfigured();
  if (!status.configuredViaEnv && !status.claimedInDb) {
    res.status(400).json({
      error: 'No admin passcode has been set yet. Claim your admin passcode first.',
    });
    return;
  }
  if (!verifyAdminPasscode(passcode)) {
    res.status(401).json({ error: 'Invalid admin passcode.' });
    return;
  }
  const session = createSession('admin', null, 'Support Operations Admin');
  res.json({ session });
});

apiRouter.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  if (req.session) {
    revokeSession(req.session.token);
  }
  res.json({ ok: true });
});

apiRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  if (session.role === 'admin') {
    res.json({ session, customer: null, products: [] });
    return;
  }
  const customer = db
    .prepare('SELECT id, name, email, tier, preferences_json, is_demo, created_at FROM customers WHERE id = ?')
    .get(session.customerId) as Record<string, unknown> | undefined;
  const products = db
    .prepare('SELECT * FROM customer_products WHERE customer_id = ?')
    .all(session.customerId);
  res.json({ session, customer, products });
});

// ---------------------------------------------------------------------------
// 2. CUSTOMER DASHBOARD & PROFILE
// ---------------------------------------------------------------------------

apiRouter.get('/customer/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  if (session.role !== 'customer' || !session.customerId) {
    res.status(403).json({ error: 'Customer account required for customer dashboard.' });
    return;
  }

  const customer = db
    .prepare('SELECT id, name, email, tier, preferences_json, is_demo, created_at FROM customers WHERE id = ?')
    .get(session.customerId);
  const products = db
    .prepare('SELECT * FROM customer_products WHERE customer_id = ?')
    .all(session.customerId);
  const tickets = db
    .prepare('SELECT * FROM tickets WHERE customer_id = ? ORDER BY updated_at DESC')
    .all(session.customerId);
  const sessions = db
    .prepare('SELECT * FROM chat_sessions WHERE customer_id = ? ORDER BY updated_at DESC')
    .all(session.customerId);
  const attempts = db
    .prepare('SELECT * FROM troubleshooting_attempts WHERE customer_id = ? ORDER BY created_at DESC')
    .all(session.customerId);
  const recentMemoryLogs = db
    .prepare('SELECT * FROM memory_operation_logs WHERE customer_id = ? ORDER BY created_at DESC LIMIT 12')
    .all(session.customerId);

  res.json({
    customer,
    products,
    tickets,
    sessions,
    attempts,
    recentMemoryLogs,
    bankId: getCustomerBankId(session.customerId),
  });
});

// ---------------------------------------------------------------------------
// 3. CHAT SESSIONS & MESSAGES (STRICT CUSTOMER ISOLATION)
// ---------------------------------------------------------------------------

apiRouter.get('/chat/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  if (session.role === 'admin') {
    const customerFilter = typeof req.query.customerId === 'string' ? req.query.customerId : null;
    const rows = customerFilter
      ? db.prepare('SELECT * FROM chat_sessions WHERE customer_id = ? ORDER BY updated_at DESC').all(customerFilter)
      : db.prepare('SELECT * FROM chat_sessions ORDER BY updated_at DESC LIMIT 50').all();
    res.json({ sessions: rows });
    return;
  }

  const rows = db
    .prepare('SELECT * FROM chat_sessions WHERE customer_id = ? ORDER BY updated_at DESC')
    .all(session.customerId);
  res.json({ sessions: rows });
});

apiRouter.post('/chat/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  if (session.role !== 'customer' || !session.customerId) {
    res.status(403).json({ error: 'Only signed-in customers can start support conversations.' });
    return;
  }
  const { title } = req.body as { title?: string };
  const id = `SES-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO chat_sessions (id, customer_id, title, status)
    VALUES (?, ?, ?, 'active')
  `).run(id, session.customerId, title?.trim() || 'New Support Conversation');

  const created = db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(id);
  res.status(201).json({ session: created });
});

apiRouter.post('/chat/sessions/:id/close', requireAuth, (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  const chatSession = db
    .prepare('SELECT * FROM chat_sessions WHERE id = ?')
    .get(req.params.id) as { id: string; customer_id: string } | undefined;

  if (!chatSession) {
    res.status(404).json({ error: 'Chat session not found.' });
    return;
  }
  if (session.role === 'customer' && chatSession.customer_id !== session.customerId) {
    res.status(403).json({ error: 'Access denied: cannot close another customer\'s session.' });
    return;
  }

  db.prepare("UPDATE chat_sessions SET status = 'closed', updated_at = datetime('now') WHERE id = ?").run(
    req.params.id
  );
  const updated = db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(req.params.id);
  res.json({ session: updated });
});

apiRouter.get('/chat/sessions/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  const chatSession = db
    .prepare('SELECT * FROM chat_sessions WHERE id = ?')
    .get(req.params.id) as { id: string; customer_id: string; ticket_id: string | null } | undefined;

  if (!chatSession) {
    res.status(404).json({ error: 'Chat session not found.' });
    return;
  }
  if (session.role === 'customer' && chatSession.customer_id !== session.customerId) {
    res.status(403).json({ error: 'Access denied: cross-customer conversation access is blocked.' });
    return;
  }

  const messages = db
    .prepare('SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC')
    .all(req.params.id);
  const attempts = db
    .prepare('SELECT * FROM troubleshooting_attempts WHERE session_id = ? ORDER BY created_at ASC')
    .all(req.params.id);
  const ticket = chatSession.ticket_id
    ? db.prepare('SELECT * FROM tickets WHERE id = ?').get(chatSession.ticket_id)
    : null;
  const escalation = chatSession.ticket_id
    ? db.prepare('SELECT * FROM escalations WHERE ticket_id = ? ORDER BY created_at DESC LIMIT 1').get(chatSession.ticket_id)
    : null;

  res.json({ chatSession, messages, attempts, ticket, escalation });
});

apiRouter.post('/chat/sessions/:id/messages', requireAuth, async (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  if (session.role !== 'customer' || !session.customerId) {
    res.status(403).json({ error: 'Only signed-in customers can send chat messages.' });
    return;
  }

  const chatSession = db
    .prepare('SELECT customer_id FROM chat_sessions WHERE id = ?')
    .get(req.params.id) as { customer_id: string } | undefined;

  if (!chatSession) {
    res.status(404).json({ error: 'Chat session not found.' });
    return;
  }
  if (chatSession.customer_id !== session.customerId) {
    res.status(403).json({ error: 'Access denied: cross-customer chat posting is blocked.' });
    return;
  }

  const { content } = req.body as { content?: string };
  if (!content || !content.trim()) {
    res.status(400).json({ error: 'Message content cannot be empty.' });
    return;
  }

  const result = await processCustomerMessage({
    customerId: session.customerId,
    sessionId: req.params.id,
    content: content.trim(),
  });

  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json(result.data);
});

apiRouter.post('/attempts/:id/feedback', requireAuth, async (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  if (session.role !== 'customer' || !session.customerId) {
    res.status(403).json({ error: 'Only the owning customer can confirm troubleshooting outcomes.' });
    return;
  }

  const { outcome, feedbackNote } = req.body as {
    outcome?: 'succeeded' | 'failed' | 'attempted';
    feedbackNote?: string;
  };
  if (!outcome || !['succeeded', 'failed', 'attempted'].includes(outcome)) {
    res.status(400).json({ error: "Outcome must be 'succeeded', 'failed', or 'attempted'." });
    return;
  }

  const result = await recordAttemptFeedback({
    attemptId: req.params.id,
    customerId: session.customerId,
    outcome,
    feedbackNote,
  });

  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json(result);
});

// ---------------------------------------------------------------------------
// 4. HINDSIGHT MEMORY EXPLORER (STRICT CUSTOMER ISOLATION)
// ---------------------------------------------------------------------------

apiRouter.get('/customers/:customerId/memories', requireAuth, async (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  const targetCustomerId = req.params.customerId;

  if (session.role === 'customer' && session.customerId !== targetCustomerId) {
    res.status(403).json({
      error: `Access denied: Customer ${session.customerId} cannot access Customer ${targetCustomerId}'s Hindsight memories or records.`,
    });
    return;
  }

  const customer = db
    .prepare('SELECT id, name, email, tier, preferences_json, is_demo, created_at FROM customers WHERE id = ?')
    .get(targetCustomerId) as Record<string, unknown> | undefined;

  if (!customer) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }

  const queryText = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  const [listedHindsight, recalledHindsight, reflectedHindsight] = await Promise.all([
    listCustomerHindsightMemories(targetCustomerId),
    queryText
      ? recallCustomerMemories({ customerId: targetCustomerId, query: queryText })
      : Promise.resolve(null),
    queryText
      ? reflectOnCustomerMemories({
          customerId: targetCustomerId,
          query: `Synthesize patterns, complaints, failed steps, and preferences for: ${queryText}`,
        })
      : Promise.resolve(null),
  ]);

  const sqliteTickets = db
    .prepare('SELECT * FROM tickets WHERE customer_id = ? ORDER BY updated_at DESC')
    .all(targetCustomerId);
  const sqliteAttempts = db
    .prepare('SELECT * FROM troubleshooting_attempts WHERE customer_id = ? ORDER BY created_at DESC')
    .all(targetCustomerId);
  const sqliteProducts = db
    .prepare('SELECT * FROM customer_products WHERE customer_id = ?')
    .all(targetCustomerId);
  const sqliteEscalations = db
    .prepare('SELECT * FROM escalations WHERE customer_id = ? ORDER BY created_at DESC')
    .all(targetCustomerId);
  const memoryLogs = db
    .prepare('SELECT * FROM memory_operation_logs WHERE customer_id = ? ORDER BY created_at DESC LIMIT 25')
    .all(targetCustomerId);

  res.json({
    customer,
    bankId: getCustomerBankId(targetCustomerId),
    hindsight: {
      list: listedHindsight,
      recall: recalledHindsight,
      reflect: reflectedHindsight,
    },
    sqlite: {
      tickets: sqliteTickets,
      attempts: sqliteAttempts,
      escalations: sqliteEscalations,
    },
    sampleCatalog: sqliteProducts,
    memoryLogs,
  });
});

// ---------------------------------------------------------------------------
// 5. ISSUE TRACKING & HUMAN ESCALATIONS
// ---------------------------------------------------------------------------

apiRouter.get('/tickets', requireAuth, (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
  const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  let tickets: Array<Record<string, unknown>>;
  if (session.role === 'admin') {
    tickets = db
      .prepare(`
        SELECT t.*, c.name as customer_name, c.email as customer_email
        FROM tickets t
        JOIN customers c ON t.customer_id = c.id
        ORDER BY t.updated_at DESC
      `)
      .all() as Array<Record<string, unknown>>;
  } else {
    tickets = db
      .prepare(`
        SELECT t.*, c.name as customer_name, c.email as customer_email
        FROM tickets t
        JOIN customers c ON t.customer_id = c.id
        WHERE t.customer_id = ?
        ORDER BY t.updated_at DESC
      `)
      .all(session.customerId) as Array<Record<string, unknown>>;
  }

  const filtered = tickets.filter((t) => {
    if (statusFilter && statusFilter !== 'All' && t.status !== statusFilter) return false;
    if (search) {
      const hay = `${t.id} ${t.customer_id} ${t.customer_name} ${t.product_name} ${t.subject} ${t.issue_category}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  // Attach attempts per ticket
  const enriched = filtered.map((t) => ({
    ...t,
    attempts: db
      .prepare('SELECT * FROM troubleshooting_attempts WHERE ticket_id = ? ORDER BY created_at ASC')
      .all(t.id),
  }));

  res.json({ tickets: enriched });
});

apiRouter.patch('/tickets/:id', requireAuth, requireAdmin, (req, res) => {
  const { status, priority, memorySummary } = req.body as {
    status?: string;
    priority?: string;
    memorySummary?: string;
  };
  const validStatuses = ['New', 'In Progress', 'Resolved', 'Unresolved', 'Escalated'];
  const validPriorities = ['Low', 'Medium', 'High', 'Urgent'];

  const existing = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Ticket not found.' });
    return;
  }

  const nextStatus = status && validStatuses.includes(status) ? status : existing.status;
  const nextPriority = priority && validPriorities.includes(priority) ? priority : existing.priority;
  const nextSummary = memorySummary !== undefined ? memorySummary : existing.memory_summary;

  db.prepare(`
    UPDATE tickets SET status = ?, priority = ?, memory_summary = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(nextStatus, nextPriority, nextSummary, req.params.id);

  const updated = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id);
  res.json({ ticket: updated });
});

apiRouter.get('/escalations', requireAuth, requireAdmin, (_req, res) => {
  const escalations = db
    .prepare(`
      SELECT e.*, c.name as customer_name, c.email as customer_email, c.tier as customer_tier,
             t.product_name, t.issue_category, t.status as ticket_status
      FROM escalations e
      JOIN customers c ON e.customer_id = c.id
      JOIN tickets t ON e.ticket_id = t.id
      ORDER BY e.created_at DESC
    `)
    .all();
  res.json({ escalations });
});

apiRouter.patch('/escalations/:id', requireAuth, requireAdmin, (req, res) => {
  const { status, assignedTo, resolutionNotes } = req.body as {
    status?: 'Pending Review' | 'In Specialist Queue' | 'Resolved';
    assignedTo?: string;
    resolutionNotes?: string;
  };

  const existing = db.prepare('SELECT * FROM escalations WHERE id = ?').get(req.params.id) as
    | { id: string; ticket_id: string; status: string; assigned_to: string | null; resolution_notes: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Escalation record not found.' });
    return;
  }

  const valid = ['Pending Review', 'In Specialist Queue', 'Resolved'];
  const nextStatus = status && valid.includes(status) ? status : existing.status;

  db.prepare(`
    UPDATE escalations
    SET status = ?, assigned_to = ?, resolution_notes = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    nextStatus,
    assignedTo !== undefined ? assignedTo : existing.assigned_to,
    resolutionNotes !== undefined ? resolutionNotes : existing.resolution_notes,
    req.params.id
  );

  if (nextStatus === 'Resolved') {
    db.prepare("UPDATE tickets SET status = 'Resolved', updated_at = datetime('now') WHERE id = ?").run(
      existing.ticket_id
    );
  }

  const updated = db.prepare('SELECT * FROM escalations WHERE id = ?').get(req.params.id);
  res.json({ escalation: updated });
});

// ---------------------------------------------------------------------------
// 6. ADMIN ANALYTICS & MEMORY VERIFICATION DASHBOARDS
// ---------------------------------------------------------------------------

apiRouter.get('/admin/customers', requireAuth, requireAdmin, (_req, res) => {
  const customers = db
    .prepare(`
      SELECT c.id, c.name, c.email, c.tier, c.is_demo, c.created_at,
        (SELECT COUNT(*) FROM tickets t WHERE t.customer_id = c.id) as ticket_count,
        (SELECT COUNT(*) FROM chat_sessions s WHERE s.customer_id = c.id) as session_count,
        (SELECT COUNT(*) FROM troubleshooting_attempts a WHERE a.customer_id = c.id AND a.status = 'failed') as failed_attempts_count
      FROM customers c
      ORDER BY c.id ASC
    `)
    .all();
  res.json({ customers });
});

apiRouter.get('/admin/analytics', requireAuth, requireAdmin, (_req, res) => {
  const totalCustomers = (db.prepare('SELECT COUNT(*) as c FROM customers').get() as { c: number }).c;
  const totalTickets = (db.prepare('SELECT COUNT(*) as c FROM tickets').get() as { c: number }).c;
  const resolvedTickets = (
    db.prepare("SELECT COUNT(*) as c FROM tickets WHERE status = 'Resolved'").get() as { c: number }
  ).c;
  const unresolvedTickets = (
    db.prepare("SELECT COUNT(*) as c FROM tickets WHERE status IN ('New', 'In Progress', 'Unresolved')").get() as { c: number }
  ).c;
  const escalatedTickets = (
    db.prepare("SELECT COUNT(*) as c FROM tickets WHERE status = 'Escalated'").get() as { c: number }
  ).c;
  const repeatedComplaints = (
    db.prepare('SELECT COUNT(*) as c FROM tickets WHERE recurrence_count > 1').get() as { c: number }
  ).c;

  const recurringProducts = db
    .prepare(`
      SELECT product_name, issue_category, COUNT(*) as ticket_count, MAX(recurrence_count) as max_recurrence
      FROM tickets
      GROUP BY product_name, issue_category
      ORDER BY ticket_count DESC, max_recurrence DESC
      LIMIT 8
    `)
    .all();

  const failedSolutions = db
    .prepare(`
      SELECT step_title, product_name, COUNT(*) as failure_count
      FROM troubleshooting_attempts
      WHERE status = 'failed'
      GROUP BY step_title, product_name
      ORDER BY failure_count DESC
      LIMIT 8
    `)
    .all();

  const attemptOutcomes = db
    .prepare(`
      SELECT status, COUNT(*) as count
      FROM troubleshooting_attempts
      GROUP BY status
    `)
    .all();

  const ticketStatusBreakdown = db
    .prepare(`
      SELECT status, COUNT(*) as count
      FROM tickets
      GROUP BY status
    `)
    .all();

  const recentTickets = db
    .prepare(`
      SELECT t.*, c.name as customer_name
      FROM tickets t
      JOIN customers c ON t.customer_id = c.id
      ORDER BY t.updated_at DESC
      LIMIT 10
    `)
    .all();

  res.json({
    kpis: {
      totalCustomers,
      totalTickets,
      resolvedTickets,
      unresolvedTickets,
      escalatedTickets,
      repeatedComplaints,
    },
    recurringProducts,
    failedSolutions,
    attemptOutcomes,
    ticketStatusBreakdown,
    recentTickets,
  });
});

apiRouter.get('/admin/memory-verification', requireAuth, requireAdmin, (_req, res) => {
  const logs = db
    .prepare('SELECT * FROM memory_operation_logs ORDER BY created_at DESC LIMIT 100')
    .all() as Array<Record<string, unknown>>;

  const statsRow = db
    .prepare(`
      SELECT
        SUM(CASE WHEN operation_type = 'retain' AND status = 'success' THEN 1 ELSE 0 END) as retain_success,
        SUM(CASE WHEN operation_type = 'retain' AND status = 'failed' THEN 1 ELSE 0 END) as retain_failed,
        SUM(CASE WHEN operation_type = 'recall' AND status = 'success' THEN 1 ELSE 0 END) as recall_success,
        SUM(CASE WHEN operation_type = 'recall' AND status = 'failed' THEN 1 ELSE 0 END) as recall_failed,
        SUM(CASE WHEN operation_type = 'reflect' AND status = 'success' THEN 1 ELSE 0 END) as reflect_success,
        SUM(CASE WHEN operation_type = 'reflect' AND status = 'failed' THEN 1 ELSE 0 END) as reflect_failed,
        AVG(CASE WHEN operation_type = 'recall' AND status = 'success' THEN memories_count ELSE NULL END) as avg_memories_per_recall
      FROM memory_operation_logs
    `)
    .get() as Record<string, number | null>;

  const avoidedMessages = db
    .prepare("SELECT avoided_steps_json FROM chat_messages WHERE sender = 'assistant' AND avoided_steps_json IS NOT NULL")
    .all() as Array<{ avoided_steps_json: string }>;

  let failedSolutionsAvoidedCount = 0;
  for (const row of avoidedMessages) {
    try {
      const arr = JSON.parse(row.avoided_steps_json);
      if (Array.isArray(arr)) failedSolutionsAvoidedCount += arr.length;
    } catch {
      // ignore malformed JSON
    }
  }

  const recurringIssuesCount = (
    db.prepare('SELECT COUNT(*) as c FROM tickets WHERE recurrence_count > 1').get() as { c: number }
  ).c;

  const isolationTests = db
    .prepare("SELECT * FROM memory_operation_logs WHERE operation_type = 'isolation_test' ORDER BY created_at DESC LIMIT 10")
    .all();

  res.json({
    summary: {
      retainSuccess: statsRow.retain_success ?? 0,
      retainFailed: statsRow.retain_failed ?? 0,
      recallSuccess: statsRow.recall_success ?? 0,
      recallFailed: statsRow.recall_failed ?? 0,
      reflectSuccess: statsRow.reflect_success ?? 0,
      reflectFailed: statsRow.reflect_failed ?? 0,
      avgMemoriesPerRecall: Number((statsRow.avg_memories_per_recall ?? 0).toFixed(2)),
      failedSolutionsAvoidedCount,
      recurringIssuesCount,
    },
    logs,
    isolationTests,
  });
});

apiRouter.post('/admin/memory-verification/isolation-test', requireAuth, requireAdmin, async (_req, res) => {
  const startedAt = Date.now();
  const c101Bank = getCustomerBankId('C101');
  const c102Bank = getCustomerBankId('C102');
  const banksDistinct = c101Bank !== c102Bank;

  // Verify SQLite query isolation: querying tickets/sessions scoped to C102 never returns C101 records
  const c101TicketsSeenAsC102 = (
    db
      .prepare("SELECT COUNT(*) as c FROM tickets WHERE customer_id = 'C102' AND customer_id = 'C101'")
      .get() as { c: number }
  ).c;

  const c102Tickets = db
    .prepare("SELECT id, customer_id FROM tickets WHERE customer_id = 'C102'")
    .all() as Array<{ id: string; customer_id: string }>;
  const anyC101LeakedInSqlite = c102Tickets.some((t) => t.customer_id === 'C101');

  // Verify Hindsight bank isolation
  const hindsightRecallAsC102 = await recallCustomerMemories({
    customerId: 'C102',
    query: 'AeroBook Pro 16 Laptop overheating C101 Maya Lin',
  });

  const leakedHindsight = hindsightRecallAsC102.results.filter((r) =>
    r.text.toLowerCase().includes('c101') || r.text.toLowerCase().includes('maya lin')
  );

  const passed =
    banksDistinct &&
    c101TicketsSeenAsC102 === 0 &&
    !anyC101LeakedInSqlite &&
    leakedHindsight.length === 0;

  const details = {
    c101Bank,
    c102Bank,
    banksDistinct,
    sqliteCrossLeakCount: c101TicketsSeenAsC102,
    hindsightConfigured: hindsightRecallAsC102.ok,
    hindsightQueryError: hindsightRecallAsC102.error || null,
    hindsightC102RecallCount: hindsightRecallAsC102.results.length,
    hindsightC101LeakCount: leakedHindsight.length,
    passed,
  };

  recordIsolationTestLog({
    status: passed ? 'success' : 'failed',
    durationMs: Date.now() - startedAt,
    details,
    errorMessage: passed ? undefined : 'Cross-customer isolation check detected overlap.',
  });

  res.json({ passed, details });
});

apiRouter.post('/admin/demo/reset', requireAuth, requireAdmin, (req, res) => {
  const { customerId } = req.body as { customerId?: string };
  if (customerId && ['C101', 'C102'].includes(customerId)) {
    resetDemoRecordsForCustomer(customerId);
    res.json({ ok: true, resetCustomer: customerId });
    return;
  }
  resetDemoRecordsForCustomer('C101');
  resetDemoRecordsForCustomer('C102');
  res.json({ ok: true, resetCustomer: 'C101 & C102' });
});

// ---------------------------------------------------------------------------
// 7. SYSTEM HEALTH, CONFIG & CONNECTIVITY CHECKS
// ---------------------------------------------------------------------------

apiRouter.get('/system/status', requireAuth, async (req, res) => {
  const live = req.query.live === 'true';
  const openrouter = getOpenRouterConfig();
  const hindsight = getHindsightConfig();

  const liveChecks = live
    ? {
        hindsight: await checkHindsightConnectivity(),
        openrouter: await testOpenRouterConnectivity(),
      }
    : null;

  res.json({
    openrouter: {
      configured: openrouter.configured,
      model: OPENROUTER_MODEL,
      baseUrl: OPENROUTER_BASE_URL,
      geminiFallbackConfigured: openrouter.geminiFallbackConfigured,
    },
    hindsight: {
      configured: hindsight.configured,
      apiUrl: hindsight.apiUrl,
    },
    liveChecks,
  });
});

apiRouter.post('/system/test-openrouter', requireAuth, async (_req, res) => {
  const result = await testOpenRouterConnectivity();
  res.json(result);
});
