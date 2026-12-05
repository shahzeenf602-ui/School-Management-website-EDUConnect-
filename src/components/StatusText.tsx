import { AlertCircle, CheckCircle2, Clock, ShieldAlert, XCircle } from 'lucide-react';

export function StatusLabel({ status }: { status: string }) {
  const s = status.toLowerCase();
  if (s === 'paid' || s === 'verified' || s === 'approved' || s === 'present' || s === 'delivered' || s === 'active' || s === 'submitted') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
        <span>{status}</span>
      </span>
    );
  }
  if (s === 'under review' || s === 'under verification' || s === 'late' || s === 'pending' || s === 'pending review' || s === 'queued' || s === 'excused') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
        <span>{status}</span>
      </span>
    );
  }
  if (s === 'not_configured') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 whitespace-nowrap">
        <ShieldAlert className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        <span>Not Configured</span>
      </span>
    );
  }
  if (s === 'overdue' || s === 'rejected' || s === 'absent' || s === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
        <span>{status}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
      <AlertCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
      <span>{status}</span>
    </span>
  );
}
