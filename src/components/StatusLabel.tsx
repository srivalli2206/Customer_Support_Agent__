import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  ShieldAlert,
  XCircle,
} from 'lucide-react';

export function StatusIndicator({ status }: { status: string }) {
  switch (status) {
    case 'Resolved':
    case 'succeeded':
    case 'success':
    case 'available':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>{status}</span>
        </span>
      );
    case 'Escalated':
    case 'Pending Review':
    case 'failed':
    case 'unavailable':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap shrink-0">
          {status === 'Escalated' ? (
            <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
          ) : (
            <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
          )}
          <span>{status}</span>
        </span>
      );
    case 'Unresolved':
    case 'In Specialist Queue':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>{status}</span>
        </span>
      );
    case 'In Progress':
    case 'attempted':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 whitespace-nowrap shrink-0">
          <Loader2 className="w-3.5 h-3.5 text-sky-600 shrink-0" />
          <span>{status}</span>
        </span>
      );
    case 'New':
    case 'suggested':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0">
          <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>{status}</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0">
          <HelpCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>{status}</span>
        </span>
      );
  }
}

export function formatUtcTimestamp(isoOrSqlite?: string | null): string {
  if (!isoOrSqlite) return '—';
  const normalized = isoOrSqlite.includes('T')
    ? isoOrSqlite
    : isoOrSqlite.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrSqlite;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
