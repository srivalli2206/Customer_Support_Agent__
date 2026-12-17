import { GoogleGenAI } from '@google/genai';
import type { RecalledMemoryItem } from './hindsightService.ts';

export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
export const OPENROUTER_MODEL = 'meta-llama/llama-3.3-70b-instruct';

export interface StructuredSupportResponse {
  reply: string;
  detectedProduct: string;
  issueCategory: string;
  suggestedStep: {
    title: string;
    instructions: string;
    safetyNote?: string | null;
  } | null;
  avoidedFailedSteps: string[];
  shouldEscalate: boolean;
  escalationReason: string | null;
  isHardwareHazard: boolean;
  customerPreferenceDetected: string | null;
  modelUsed: string;
}

export function getOpenRouterConfig(): {
  configured: boolean;
  model: string;
  baseUrl: string;
  geminiFallbackConfigured: boolean;
} {
  const apiKey = (process.env.OPENROUTER_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  return {
    configured: apiKey.length > 0,
    model: OPENROUTER_MODEL,
    baseUrl: OPENROUTER_BASE_URL,
    geminiFallbackConfigured: geminiKey.length > 0,
  };
}

function extractJsonFromText(raw: string): Record<string, unknown> | null {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : withoutThink;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function normalizeParsedResponse(
  rawText: string,
  modelLabel: string,
  products: Array<{ product_name: string }>,
  failedAttempts: Array<{ step_title: string }>
): StructuredSupportResponse {
  const parsed = extractJsonFromText(rawText);
  if (!parsed || typeof parsed.reply !== 'string') {
    const cleanFallback = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    return {
      reply: cleanFallback,
      detectedProduct: products[0]?.product_name || 'Purchased Product',
      issueCategory: 'General Support',
      suggestedStep: null,
      avoidedFailedSteps: failedAttempts.map((f) => f.step_title),
      shouldEscalate: failedAttempts.length >= 2,
      escalationReason:
        failedAttempts.length >= 2
          ? 'Multiple prior troubleshooting steps failed for this customer issue.'
          : null,
      isHardwareHazard: false,
      customerPreferenceDetected: null,
      modelUsed: modelLabel,
    };
  }

  const rawStep = parsed.suggestedStep as Record<string, unknown> | null | undefined;
  const suggestedStep =
    rawStep && typeof rawStep.title === 'string' && typeof rawStep.instructions === 'string'
      ? {
          title: rawStep.title,
          instructions: rawStep.instructions,
          safetyNote: typeof rawStep.safetyNote === 'string' ? rawStep.safetyNote : null,
        }
      : null;

  return {
    reply: parsed.reply,
    detectedProduct:
      typeof parsed.detectedProduct === 'string' && parsed.detectedProduct.trim()
        ? parsed.detectedProduct
        : products[0]?.product_name || 'General Product',
    issueCategory:
      typeof parsed.issueCategory === 'string' && parsed.issueCategory.trim()
        ? parsed.issueCategory
        : 'General Support',
    suggestedStep,
    avoidedFailedSteps: Array.isArray(parsed.avoidedFailedSteps)
      ? parsed.avoidedFailedSteps.filter((x): x is string => typeof x === 'string')
      : [],
    shouldEscalate: Boolean(parsed.shouldEscalate),
    escalationReason:
      typeof parsed.escalationReason === 'string' ? parsed.escalationReason : null,
    isHardwareHazard: Boolean(parsed.isHardwareHazard),
    customerPreferenceDetected:
      typeof parsed.customerPreferenceDetected === 'string'
        ? parsed.customerPreferenceDetected
        : null,
    modelUsed: modelLabel,
  };
}

async function callOpenRouterCompletions(
  apiKey: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { maxTokens: number; temperature: number; useJsonFormat: boolean }
): Promise<{ ok: true; content: string } | { ok: false; status?: number; error: string }> {
  const referer = (process.env.APP_URL || 'http://localhost:3000').trim();
  const response = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': referer,
      'X-Title': 'SupportMind AI',
    },
    body: JSON.stringify({
      model: OPENROUTER_MODEL,
      messages,
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      ...(options.useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  const rawBody = await response.text();
  let parsedBody: Record<string, unknown> = {};
  if (rawBody) {
    try {
      parsedBody = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      parsedBody = {};
    }
  }

  if (!response.ok) {
    const errObj = parsedBody.error as Record<string, unknown> | undefined;
    const msg =
      typeof errObj?.message === 'string'
        ? errObj.message
        : rawBody || `HTTP ${response.status}`;
    return { ok: false, status: response.status, error: msg };
  }

  const choices = parsedBody.choices as Array<{ message?: { content?: string } }> | undefined;
  const content = choices?.[0]?.message?.content || '';
  if (!content.trim()) {
    return {
      ok: false,
      status: response.status,
      error: `OpenRouter model (${OPENROUTER_MODEL}) returned an empty response.`,
    };
  }

  return { ok: true, content };
}

export async function generateSupportResponse(params: {
  customerId: string;
  customerName: string;
  customerPreferences: Record<string, unknown>;
  products: Array<{ product_name: string; sku: string; category: string; warranty_status: string }>;
  userMessage: string;
  conversationHistory: Array<{ sender: string; content: string }>;
  recalledMemories: RecalledMemoryItem[];
  hindsightAvailable: boolean;
  hindsightError?: string;
  reflectionSummary?: string | null;
  previousAttempts: Array<{
    product_name: string;
    issue_summary: string;
    step_title: string;
    status: string;
    customer_feedback: string | null;
    created_at: string;
  }>;
}): Promise<{ ok: true; data: StructuredSupportResponse } | { ok: false; error: string }> {
  const cfg = getOpenRouterConfig();
  if (!cfg.configured && !cfg.geminiFallbackConfigured) {
    return {
      ok: false,
      error:
        'OPENROUTER_API_KEY is not configured on the server. Add OPENROUTER_API_KEY to your environment secrets to enable Meta Llama responses.',
    };
  }

  const failedAttempts = params.previousAttempts.filter((a) => a.status === 'failed');
  const succeededAttempts = params.previousAttempts.filter((a) => a.status === 'succeeded');
  const otherAttempts = params.previousAttempts.filter(
    (a) => a.status !== 'failed' && a.status !== 'succeeded'
  );

  const memorySection = params.hindsightAvailable
    ? params.recalledMemories.length > 0
      ? params.recalledMemories
          .map(
            (m, i) =>
              `${i + 1}. [${m.type}] ${m.text}${m.context ? ` (context: ${m.context})` : ''}`
          )
          .join('\n')
      : 'No prior memories were returned from Hindsight for this query (first-time topic or new customer).'
    : `HINDSIGHT MEMORY RETRIEVAL FAILED: ${params.hindsightError || 'Unavailable'}. You MUST NOT claim to remember remote Hindsight memories that were not retrieved.`;

  const reflectionSection = params.reflectionSummary
    ? `Hindsight Reflection Synthesis:\n${params.reflectionSummary}`
    : 'No Hindsight reflection synthesis available.';

  const systemPrompt = `You are SupportMind AI, a senior e-commerce customer support specialist with persistent customer memory.
Current authenticated customer: ${params.customerName} (ID: ${params.customerId}).
Customer preferences: ${JSON.stringify(params.customerPreferences)}
Purchased products on file:
${
  params.products.length > 0
    ? params.products
        .map(
          (p) =>
            `- ${p.product_name} (SKU: ${p.sku}, Category: ${p.category}, Warranty: ${p.warranty_status})`
        )
        .join('\n')
    : '- No pre-registered orders on file; infer the product from the customer message.'
}

=== HINDSIGHT PERSISTENT MEMORY (RECALLED FOR ${params.customerId}) ===
${memorySection}

${reflectionSection}

=== STRUCTURED TROUBLESHOOTING HISTORY (SQLite) ===
FAILED SOLUTIONS (STRICTLY DO NOT REPEAT THESE):
${failedAttempts.length > 0 ? failedAttempts.map((a) => `- "${a.step_title}" for ${a.product_name} (${a.issue_summary}) -> FAILED. Feedback: ${a.customer_feedback || 'Did not work'}`).join('\n') : 'None recorded yet.'}

SUCCESSFUL SOLUTIONS (Worked previously):
${succeededAttempts.length > 0 ? succeededAttempts.map((a) => `- "${a.step_title}" for ${a.product_name} (${a.issue_summary}) -> SUCCEEDED`).join('\n') : 'None recorded yet.'}

PENDING / ATTEMPTED SOLUTIONS:
${otherAttempts.length > 0 ? otherAttempts.map((a) => `- "${a.step_title}" [${a.status}]`).join('\n') : 'None.'}

CRITICAL INSTRUCTIONS:
1. If Hindsight memory or failed attempts show the customer already reported this issue and a troubleshooting step failed:
   - Explicitly acknowledge which earlier step did not work (using only verified recalled memories or SQLite troubleshooting history above).
   - NEVER suggest or repeat any previously failed troubleshooting step.
   - Recommend a distinctly new, safe, non-destructive troubleshooting step.
   - Ask the customer to confirm whether this new step resolves the issue.
2. If 2 or more troubleshooting steps have ALREADY failed for the same ongoing issue, OR if the customer reports any electrical/hardware hazard (smoke, sparks, burning smell, swollen battery, liquid damage, electric shock):
   - Set "shouldEscalate": true, explain clearly why you are escalating to a human hardware specialist, and avoid unsafe DIY instructions.
3. If Hindsight retrieval failed ("HINDSIGHT MEMORY RETRIEVAL FAILED"), be transparent that Hindsight Cloud memory could not be retrieved right now; do not claim to recall prior conversations unless they appear in the current session or SQLite troubleshooting history.
4. Respond ONLY with a valid JSON object matching this exact schema:
{
  "reply": "string - clear, empathetic, personalized customer response",
  "detectedProduct": "string - product name",
  "issueCategory": "string - short category like Thermal / Overheating, Connectivity, Audio, Power, General",
  "suggestedStep": {
    "title": "string - concise step title (under 10 words)",
    "instructions": "string - clear actionable instructions for the customer",
    "safetyNote": "string or null"
  } | null,
  "avoidedFailedSteps": ["string - names of previously failed steps you intentionally avoided"],
  "shouldEscalate": boolean,
  "escalationReason": "string or null",
  "isHardwareHazard": boolean,
  "customerPreferenceDetected": "string or null"
}`;

  // Primary path: Meta Llama 3.3 70B Instruct via OpenRouter when OPENROUTER_API_KEY is configured
  if (cfg.configured) {
    const apiKey = process.env.OPENROUTER_API_KEY!.trim();
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: systemPrompt },
      ...params.conversationHistory.slice(-8).map((m) => ({
        role: (m.sender === 'customer' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: m.content,
      })),
      { role: 'user', content: params.userMessage },
    ];

    try {
      let result = await callOpenRouterCompletions(apiKey, messages, {
        maxTokens: 1024,
        temperature: 0.3,
        useJsonFormat: true,
      });

      if (
        !result.ok &&
        (result.error.toLowerCase().includes('response_format') ||
          result.error.toLowerCase().includes('json'))
      ) {
        result = await callOpenRouterCompletions(apiKey, messages, {
          maxTokens: 1024,
          temperature: 0.3,
          useJsonFormat: false,
        });
      }

      if (!result.ok) {
        return { ok: false, error: `OpenRouter API request failed: ${result.error}` };
      }

      return {
        ok: true,
        data: normalizeParsedResponse(result.content, OPENROUTER_MODEL, params.products, failedAttempts),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `OpenRouter API request failed: ${msg}` };
    }
  }

  // Real server-side Gemini fallback when OPENROUTER_API_KEY is unset and GEMINI_API_KEY is present
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const historyTranscript = params.conversationHistory
    .slice(-8)
    .map((m) => `${m.sender === 'customer' ? 'Customer' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const prompt = historyTranscript
    ? `Previous messages in this session:\n${historyTranscript}\n\nLatest Customer Message:\n${params.userMessage}`
    : `Latest Customer Message:\n${params.userMessage}`;

  const fallbackModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  let lastGeminiErr = '';

  for (const fallbackModel of fallbackModels) {
    try {
      const response = await ai.models.generateContent({
        model: fallbackModel,
        contents: prompt,
        config: {
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          temperature: 0.3,
        },
      });

      const rawText = response.text || '';
      if (!rawText.trim()) {
        lastGeminiErr = `Model ${fallbackModel} returned an empty response.`;
        continue;
      }

      return {
        ok: true,
        data: normalizeParsedResponse(
          rawText,
          `${fallbackModel} (fallback — set OPENROUTER_API_KEY for Meta Llama)`,
          params.products,
          failedAttempts
        ),
      };
    } catch (err) {
      lastGeminiErr = err instanceof Error ? err.message : String(err);
    }
  }

  return { ok: false, error: `LLM request failed: ${lastGeminiErr}` };
}

export async function testOpenRouterConnectivity(): Promise<{
  configured: boolean;
  reachable: boolean;
  model: string;
  baseUrl: string;
  latencyMs?: number;
  responsePreview?: string;
  geminiFallbackConfigured: boolean;
  error?: string;
}> {
  const cfg = getOpenRouterConfig();
  if (!cfg.configured) {
    return {
      configured: false,
      reachable: false,
      model: OPENROUTER_MODEL,
      baseUrl: OPENROUTER_BASE_URL,
      geminiFallbackConfigured: cfg.geminiFallbackConfigured,
      error:
        'OPENROUTER_API_KEY is not configured in server environment secrets. Real OpenRouter connectivity test cannot pass without OPENROUTER_API_KEY.',
    };
  }

  const startedAt = Date.now();
  try {
    const result = await callOpenRouterCompletions(
      process.env.OPENROUTER_API_KEY!.trim(),
      [{ role: 'user', content: 'Reply with OK.' }],
      { maxTokens: 16, temperature: 0, useJsonFormat: false }
    );
    const latencyMs = Date.now() - startedAt;

    if (!result.ok) {
      return {
        configured: true,
        reachable: false,
        model: OPENROUTER_MODEL,
        baseUrl: OPENROUTER_BASE_URL,
        latencyMs,
        geminiFallbackConfigured: cfg.geminiFallbackConfigured,
        error: result.error,
      };
    }

    return {
      configured: true,
      reachable: true,
      model: OPENROUTER_MODEL,
      baseUrl: OPENROUTER_BASE_URL,
      latencyMs,
      responsePreview: result.content.trim().slice(0, 60),
      geminiFallbackConfigured: cfg.geminiFallbackConfigured,
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      model: OPENROUTER_MODEL,
      baseUrl: OPENROUTER_BASE_URL,
      latencyMs: Date.now() - startedAt,
      geminiFallbackConfigured: cfg.geminiFallbackConfigured,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
