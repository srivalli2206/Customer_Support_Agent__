import Database from 'better-sqlite3';
import crypto from 'crypto';
import path from 'path';

const DB_PATH = path.resolve(process.cwd(), 'supportmind.db');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string, existingSalt?: string): string {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      tier TEXT NOT NULL DEFAULT 'Standard',
      preferences_json TEXT NOT NULL DEFAULT '{}',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_products (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      sku TEXT NOT NULL,
      category TEXT NOT NULL,
      order_number TEXT NOT NULL,
      purchased_at TEXT NOT NULL,
      warranty_status TEXT NOT NULL DEFAULT 'Active',
      is_sample_data INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK(role IN ('customer', 'admin')),
      customer_id TEXT,
      display_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'closed')),
      ticket_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      issue_category TEXT NOT NULL,
      subject TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'New' CHECK(status IN ('New', 'In Progress', 'Resolved', 'Unresolved', 'Escalated')),
      priority TEXT NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Low', 'Medium', 'High', 'Urgent')),
      recurrence_count INTEGER NOT NULL DEFAULT 1,
      memory_summary TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      sender TEXT NOT NULL CHECK(sender IN ('customer', 'assistant', 'system')),
      content TEXT NOT NULL,
      recalled_memories_json TEXT,
      reflection_summary TEXT,
      memory_status TEXT,
      memory_error TEXT,
      avoided_steps_json TEXT,
      model_used TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS troubleshooting_attempts (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      message_id TEXT,
      customer_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      issue_summary TEXT NOT NULL,
      step_title TEXT NOT NULL,
      step_instructions TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'suggested' CHECK(status IN ('suggested', 'attempted', 'succeeded', 'failed', 'unknown')),
      customer_feedback TEXT,
      retained_to_hindsight INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
      FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS escalations (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      issue_summary TEXT NOT NULL,
      attempted_solutions_json TEXT NOT NULL,
      customer_history_summary TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending Review' CHECK(status IN ('Pending Review', 'In Specialist Queue', 'Resolved')),
      assigned_to TEXT,
      resolution_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS memory_operation_logs (
      id TEXT PRIMARY KEY,
      operation_type TEXT NOT NULL CHECK(operation_type IN ('retain', 'recall', 'reflect', 'bank_init', 'list', 'isolation_test')),
      customer_id TEXT,
      bank_id TEXT,
      session_id TEXT,
      status TEXT NOT NULL CHECK(status IN ('success', 'failed')),
      memories_count INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      details_json TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedDemoCustomers();
}

export function seedDemoCustomers(): void {
  const upsertCustomer = db.prepare(`
    INSERT INTO customers (id, name, email, password_hash, tier, preferences_json, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(id) DO NOTHING
  `);

  upsertCustomer.run(
    'C101',
    'Maya Lin',
    'maya.lin@example.com',
    hashPassword('demo-c101'),
    'Pro Member',
    JSON.stringify({
      communicationStyle: 'Concise, technical step-by-step instructions',
      preferredChannel: 'In-app Support Chat',
      timezone: 'America/Los_Angeles',
    })
  );

  upsertCustomer.run(
    'C102',
    'David Park',
    'david.park@example.com',
    hashPassword('demo-c102'),
    'Standard',
    JSON.stringify({
      communicationStyle: 'Guided walkthroughs without jargon',
      preferredChannel: 'In-app Support Chat',
      timezone: 'America/New_York',
    })
  );

  const upsertProduct = db.prepare(`
    INSERT INTO customer_products (id, customer_id, product_name, sku, category, order_number, purchased_at, warranty_status, is_sample_data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(id) DO NOTHING
  `);

  upsertProduct.run(
    'PROD-C101-1',
    'C101',
    'AeroBook Pro 16 Laptop',
    'ABP-16-M3-2026',
    'Laptops',
    'ORD-88412',
    '2026-08-14',
    'Active (2-Year Care)'
  );
  upsertProduct.run(
    'PROD-C101-2',
    'C101',
    'StudioSound ANC Headphones',
    'SSH-400-BLK',
    'Audio',
    'ORD-89003',
    '2026-10-02',
    'Active'
  );

  upsertProduct.run(
    'PROD-C102-1',
    'C102',
    'SmartHome Hub X2',
    'SHH-X2-WHT',
    'Smart Home',
    'ORD-91044',
    '2026-09-19',
    'Active'
  );
  upsertProduct.run(
    'PROD-C102-2',
    'C102',
    'VisionView 34" UltraWide Monitor',
    'VV-34UW-QHD',
    'Monitors',
    'ORD-92118',
    '2026-11-05',
    'Active'
  );
}

export function resetDemoRecordsForCustomer(customerId: string): void {
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM escalations WHERE customer_id = ?').run(customerId);
    db.prepare('DELETE FROM troubleshooting_attempts WHERE customer_id = ?').run(customerId);
    db.prepare('DELETE FROM chat_messages WHERE customer_id = ?').run(customerId);
    db.prepare('DELETE FROM chat_sessions WHERE customer_id = ?').run(customerId);
    db.prepare('DELETE FROM tickets WHERE customer_id = ?').run(customerId);
  });
  tx();
}
