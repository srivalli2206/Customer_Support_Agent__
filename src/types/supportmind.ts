export type UserRole = 'customer' | 'admin';

export interface AuthSession {
  token: string;
  role: UserRole;
  customerId: string | null;
  displayName: string;
  expiresAt: string;
}

export interface CustomerProfile {
  id: string;
  name: string;
  email: string;
  tier: string;
  preferences_json: string;
  is_demo: number;
  created_at: string;
}

export interface CustomerProduct {
  id: string;
  customer_id: string;
  product_name: string;
  sku: string;
  category: string;
  order_number: string;
  purchased_at: string;
  warranty_status: string;
  is_sample_data: number;
}

export interface TicketRecord {
  id: string;
  customer_id: string;
  customer_name?: string;
  customer_email?: string;
  product_name: string;
  issue_category: string;
  subject: string;
  status: 'New' | 'In Progress' | 'Resolved' | 'Unresolved' | 'Escalated';
  priority: 'Low' | 'Medium' | 'High' | 'Urgent';
  recurrence_count: number;
  memory_summary: string | null;
  created_at: string;
  updated_at: string;
  attempts?: TroubleshootingAttempt[];
}

export interface ChatSessionRecord {
  id: string;
  customer_id: string;
  title: string;
  status: 'active' | 'closed';
  ticket_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecalledMemoryItem {
  id: string;
  type: string;
  text: string;
  context?: string | null;
  occurredStart?: string | null;
  mentionedAt?: string | null;
  tags?: string[];
}

export interface ChatMessageRecord {
  id: string;
  session_id: string;
  customer_id: string;
  sender: 'customer' | 'assistant' | 'system';
  content: string;
  recalled_memories_json: string | null;
  reflection_summary: string | null;
  memory_status: 'available' | 'unavailable' | null;
  memory_error: string | null;
  avoided_steps_json: string | null;
  model_used: string | null;
  created_at: string;
}

export interface TroubleshootingAttempt {
  id: string;
  ticket_id: string;
  session_id: string;
  message_id: string | null;
  customer_id: string;
  product_name: string;
  issue_summary: string;
  step_title: string;
  step_instructions: string;
  status: 'suggested' | 'attempted' | 'succeeded' | 'failed' | 'unknown';
  customer_feedback: string | null;
  retained_to_hindsight: number;
  created_at: string;
  updated_at: string;
}

export interface EscalationRecord {
  id: string;
  ticket_id: string;
  customer_id: string;
  customer_name?: string;
  customer_email?: string;
  customer_tier?: string;
  product_name?: string;
  issue_category?: string;
  ticket_status?: string;
  reason: string;
  issue_summary: string;
  attempted_solutions_json: string;
  customer_history_summary: string;
  status: 'Pending Review' | 'In Specialist Queue' | 'Resolved';
  assigned_to: string | null;
  resolution_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface MemoryOperationLog {
  id: string;
  operation_type: 'retain' | 'recall' | 'reflect' | 'bank_init' | 'list' | 'isolation_test';
  customer_id: string | null;
  bank_id: string | null;
  session_id: string | null;
  status: 'success' | 'failed';
  memories_count: number;
  duration_ms: number;
  details_json: string | null;
  error_message: string | null;
  created_at: string;
}

export interface AuthConfigStatus {
  adminConfiguredViaEnv: boolean;
  adminClaimedInDb: boolean;
  openrouterConfigured: boolean;
  openrouterModel: string;
  openrouterBaseUrl: string;
  hindsightConfigured: boolean;
  hindsightApiUrl: string;
}

export type AppPage =
  | 'dashboard'
  | 'chat'
  | 'history'
  | 'memory'
  | 'tickets'
  | 'escalations'
  | 'analytics'
  | 'verification'
  | 'settings';
