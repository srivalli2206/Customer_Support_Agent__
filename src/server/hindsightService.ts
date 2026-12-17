import crypto from 'crypto';
import { HindsightClient } from '@vectorize-io/hindsight-client';
import { db } from './db.ts';

export interface RecalledMemoryItem {
  id: string;
  type: string;
  text: string;
  context?: string | null;
  occurredStart?: string | null;
  mentionedAt?: string | null;
  tags?: string[];
  score?: number;
}

export interface HindsightRecallOutcome {
  ok: boolean;
  bankId: string;
  results: RecalledMemoryItem[];
  durationMs: number;
  error?: string;
}

export interface HindsightReflectOutcome {
  ok: boolean;
  bankId: string;
  text: string;
  basedOnCount: number;
  durationMs: number;
  error?: string;
}

export interface HindsightRetainOutcome {
  ok: boolean;
  bankId: string;
  durationMs: number;
  error?: string;
}

export interface HindsightListOutcome {
  ok: boolean;
  bankId: string;
  items: Array<{
    id: string;
    text: string;
    factType: string;
    context?: string | null;
    createdAt?: string | null;
    tags?: string[];
  }>;
  total: number;
  durationMs: number;
  error?: string;
}

const initializedBanks = new Set<string>();

const CLOUD_HINDSIGHT_URL = 'https://api.hindsight.vectorize.io';

export function getHindsightConfig(): {
  apiUrl: string;
  apiKey: string;
  configured: boolean;
  isCloud: boolean;
} {
  const apiUrl = (process.env.HINDSIGHT_API_URL || CLOUD_HINDSIGHT_URL).trim();
  const apiKey = (process.env.HINDSIGHT_API_KEY || '').trim();
  const isCloud = apiUrl === CLOUD_HINDSIGHT_URL || apiUrl.includes('hindsight.vectorize.io');
  return {
    apiUrl,
    apiKey,
    isCloud,
    configured: isCloud ? apiKey.length > 0 : apiUrl.length > 0,
  };
}

export function getCustomerBankId(customerId: string): string {
  const sanitized = customerId.replace(/[^a-zA-Z0-9_-]/g, '');
  return `supportmind-customer-${sanitized}`;
}

function createHindsightClient(): HindsightClient | null {
  const cfg = getHindsightConfig();
  if (!cfg.configured) return null;
  return new HindsightClient({
    baseUrl: cfg.apiUrl,
    ...(cfg.apiKey ? { apiKey: cfg.apiKey } : {}),
    maxAttempts: 2,
  });
}

function logMemoryOperation(params: {
  operationType: 'retain' | 'recall' | 'reflect' | 'bank_init' | 'list' | 'isolation_test';
  customerId: string | null;
  bankId: string | null;
  sessionId?: string | null;
  status: 'success' | 'failed';
  memoriesCount?: number;
  durationMs: number;
  details?: unknown;
  errorMessage?: string | null;
}): void {
  db.prepare(`
    INSERT INTO memory_operation_logs (
      id, operation_type, customer_id, bank_id, session_id,
      status, memories_count, duration_ms, details_json, error_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `MEMLOG-${crypto.randomUUID().slice(0, 8)}`,
    params.operationType,
    params.customerId,
    params.bankId,
    params.sessionId || null,
    params.status,
    params.memoriesCount ?? 0,
    params.durationMs,
    params.details !== undefined ? JSON.stringify(params.details) : null,
    params.errorMessage || null
  );
}

export async function ensureCustomerBank(
  customerId: string,
  sessionId?: string
): Promise<{ ok: boolean; error?: string }> {
  const bankId = getCustomerBankId(customerId);
  if (initializedBanks.has(bankId)) {
    return { ok: true };
  }

  const client = createHindsightClient();
  if (!client) {
    return { ok: false, error: 'HINDSIGHT_API_KEY is not configured on the server.' };
  }

  const startedAt = Date.now();
  try {
    await client.createBank(bankId, {
      name: `SupportMind Customer ${customerId}`,
      retainMission:
        'Extract e-commerce product names, customer complaints, troubleshooting steps suggested or attempted, explicit outcomes (succeeded, failed, unresolved), customer communication preferences, and escalation events.',
      reflectMission:
        'Synthesize recurring customer complaints, troubleshooting steps that already failed (so agents never repeat them), solutions that worked, and unresolved issues for this customer only.',
      enableObservations: true,
    });
    initializedBanks.add(bankId);
    logMemoryOperation({
      operationType: 'bank_init',
      customerId,
      bankId,
      sessionId,
      status: 'success',
      durationMs: Date.now() - startedAt,
      details: { action: 'createBank' },
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logMemoryOperation({
      operationType: 'bank_init',
      customerId,
      bankId,
      sessionId,
      status: 'failed',
      durationMs: Date.now() - startedAt,
      errorMessage: msg,
    });
    return { ok: false, error: msg };
  }
}

export async function retainCustomerMemory(params: {
  customerId: string;
  sessionId?: string;
  content: string;
  context: string;
  tags?: string[];
  metadata?: Record<string, string>;
}): Promise<HindsightRetainOutcome> {
  const bankId = getCustomerBankId(params.customerId);
  const client = createHindsightClient();
  const startedAt = Date.now();

  if (!client) {
    const err = 'HINDSIGHT_API_KEY is not configured on the server.';
    logMemoryOperation({
      operationType: 'retain',
      customerId: params.customerId,
      bankId,
      sessionId: params.sessionId,
      status: 'failed',
      durationMs: 0,
      errorMessage: err,
      details: { context: params.context },
    });
    return { ok: false, bankId, durationMs: 0, error: err };
  }

  try {
    await ensureCustomerBank(params.customerId, params.sessionId);
    const response = await client.retain(bankId, params.content, {
      timestamp: new Date(),
      context: params.context,
      tags: params.tags,
      metadata: params.metadata,
      async: false,
    });

    const durationMs = Date.now() - startedAt;
    logMemoryOperation({
      operationType: 'retain',
      customerId: params.customerId,
      bankId,
      sessionId: params.sessionId,
      status: 'success',
      memoriesCount: response.items_count ?? 1,
      durationMs,
      details: {
        context: params.context,
        tags: params.tags,
        contentPreview: params.content.slice(0, 220),
      },
    });
    return { ok: true, bankId, durationMs };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : String(err);
    logMemoryOperation({
      operationType: 'retain',
      customerId: params.customerId,
      bankId,
      sessionId: params.sessionId,
      status: 'failed',
      durationMs,
      errorMessage: msg,
      details: { context: params.context },
    });
    return { ok: false, bankId, durationMs, error: msg };
  }
}

export async function recallCustomerMemories(params: {
  customerId: string;
  sessionId?: string;
  query: string;
}): Promise<HindsightRecallOutcome> {
  const bankId = getCustomerBankId(params.customerId);
  const client = createHindsightClient();
  const startedAt = Date.now();

  if (!client) {
    const err = 'HINDSIGHT_API_KEY is not configured on the server.';
    logMemoryOperation({
      operationType: 'recall',
      customerId: params.customerId,
      bankId,
      sessionId: params.sessionId,
      status: 'failed',
      durationMs: 0,
      errorMessage: err,
      details: { query: params.query },
    });
    return { ok: false, bankId, results: [], durationMs: 0, error: err };
  }

  try {
    await ensureCustomerBank(params.customerId, params.sessionId);
    const response = await client.recall(bankId, params.query, {
      budget: 'mid',
      maxTokens: 1800,
    });

    const results: RecalledMemoryItem[] = (response.results || []).map((item) => ({
      id: item.id,
      type: item.type || 'experience',
      text: item.text,
      context: item.context ?? null,
      occurredStart: item.occurred_start ?? null,
      mentionedAt: item.mentioned_at ?? null,
      tags: item.tags ?? [],
    }));

    const durationMs = Date.now() - startedAt;
    logMemoryOperation({
      operationType: 'recall',
      customerId: params.customerId,
      bankId,
      sessionId: params.sessionId,
      status: 'success',
      memoriesCount: results.length,
      durationMs,
      details: {
        query: params.query,
        retrievedIds: results.map((r) => r.id),
      },
    });

    return { ok: true, bankId, results, durationMs };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : String(err);
    logMemoryOperation({
      operationType: 'recall',
      customerId: params.customerId,
      bankId,
      sessionId: params.sessionId,
      status: 'failed',
      durationMs,
      errorMessage: msg,
      details: { query: params.query },
    });
    return { ok: false, bankId, results: [], durationMs, error: msg };
  }
}

export async function reflectOnCustomerMemories(params: {
  customerId: string;
  sessionId?: string;
  query: string;
  context?: string;
}): Promise<HindsightReflectOutcome> {
  const bankId = getCustomerBankId(params.customerId);
  const client = createHindsightClient();
  const startedAt = Date.now();

  if (!client) {
    const err = 'HINDSIGHT_API_KEY is not configured on the server.';
    logMemoryOperation({
      operationType: 'reflect',
      customerId: params.customerId,
      bankId,
      sessionId: params.sessionId,
      status: 'failed',
      durationMs: 0,
      errorMessage: err,
    });
    return { ok: false, bankId, text: '', basedOnCount: 0, durationMs: 0, error: err };
  }

  try {
    await ensureCustomerBank(params.customerId, params.sessionId);
    const response = await client.reflect(bankId, params.query, {
      context: params.context,
      budget: 'low',
      includeFacts: true,
    });

    const durationMs = Date.now() - startedAt;
    const basedOnCount = response.based_on
      ? Object.values(response.based_on).reduce(
          (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
          0
        )
      : 0;

    logMemoryOperation({
      operationType: 'reflect',
      customerId: params.customerId,
      bankId,
      sessionId: params.sessionId,
      status: 'success',
      memoriesCount: basedOnCount,
      durationMs,
      details: {
        query: params.query,
        reflectionPreview: (response.text || '').slice(0, 220),
      },
    });

    return {
      ok: true,
      bankId,
      text: response.text || '',
      basedOnCount,
      durationMs,
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : String(err);
    logMemoryOperation({
      operationType: 'reflect',
      customerId: params.customerId,
      bankId,
      sessionId: params.sessionId,
      status: 'failed',
      durationMs,
      errorMessage: msg,
    });
    return { ok: false, bankId, text: '', basedOnCount: 0, durationMs, error: msg };
  }
}

export async function listCustomerHindsightMemories(
  customerId: string
): Promise<HindsightListOutcome> {
  const bankId = getCustomerBankId(customerId);
  const client = createHindsightClient();
  const startedAt = Date.now();

  if (!client) {
    return {
      ok: false,
      bankId,
      items: [],
      total: 0,
      durationMs: 0,
      error: 'HINDSIGHT_API_KEY is not configured on the server.',
    };
  }

  try {
    await ensureCustomerBank(customerId);
    const response = await client.listMemories(bankId, { limit: 50, offset: 0 });
    const items = (response.items || []).map((item) => ({
      id: item.id,
      text: item.text ?? '',
      factType: item.fact_type || 'experience',
      context: item.context ?? null,
      createdAt: item.date ?? null,
      tags: [],
    }));
    const durationMs = Date.now() - startedAt;

    logMemoryOperation({
      operationType: 'list',
      customerId,
      bankId,
      status: 'success',
      memoriesCount: items.length,
      durationMs,
    });

    return {
      ok: true,
      bankId,
      items,
      total: response.total ?? items.length,
      durationMs,
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : String(err);
    logMemoryOperation({
      operationType: 'list',
      customerId,
      bankId,
      status: 'failed',
      durationMs,
      errorMessage: msg,
    });
    return { ok: false, bankId, items: [], total: 0, durationMs, error: msg };
  }
}

export async function checkHindsightConnectivity(): Promise<{
  configured: boolean;
  reachable: boolean;
  apiUrl: string;
  apiVersion?: string;
  error?: string;
}> {
  const cfg = getHindsightConfig();
  if (!cfg.configured) {
    return {
      configured: false,
      reachable: false,
      apiUrl: cfg.apiUrl,
      error: 'HINDSIGHT_API_KEY is missing in server environment variables.',
    };
  }
  const client = createHindsightClient();
  if (!client) {
    return {
      configured: false,
      reachable: false,
      apiUrl: cfg.apiUrl,
      error: 'Unable to initialize HindsightClient.',
    };
  }
  try {
    const version = await client.getVersion();
    return {
      configured: true,
      reachable: true,
      apiUrl: cfg.apiUrl,
      apiVersion: version.api_version,
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      apiUrl: cfg.apiUrl,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function recordIsolationTestLog(params: {
  status: 'success' | 'failed';
  durationMs: number;
  details: unknown;
  errorMessage?: string;
}): void {
  logMemoryOperation({
    operationType: 'isolation_test',
    customerId: 'C102->C101',
    bankId: `${getCustomerBankId('C102')} != ${getCustomerBankId('C101')}`,
    status: params.status,
    durationMs: params.durationMs,
    details: params.details,
    errorMessage: params.errorMessage,
  });
}
