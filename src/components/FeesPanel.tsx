import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BellRing, Check, CreditCard, Download, FileUp, Plus, X } from 'lucide-react';
import { apiFetch, downloadProtectedFile, fileToBase64Payload } from '../lib/api.ts';
import { downloadFeeReceiptPdf } from '../lib/pdf.ts';
import type { FeeChallan, MetaData, StudentRecord, User } from '../types.ts';
import { StatusLabel } from './StatusText.tsx';

interface FeesPanelProps {
  user: User;
  meta: MetaData;
  onRefreshDashboard: () => void;
}

const PAYMENT_INSTRUCTIONS: Record<string, { accountTitle: string; accountNo: string; bankDetail: string }> = {
  JazzCash: {
    accountTitle: 'EduConnect Academy Trust',
    accountNo: '0300-8451200',
    bankDetail: 'JazzCash Merchant Till ID: 984210 · Include Challan # in reference notes.',
  },
  Easypaisa: {
    accountTitle: 'EduConnect Academy Trust',
    accountNo: '0345-6120987',
    bankDetail: 'Easypaisa Wallet · Save screenshot or PDF confirmation with TID.',
  },
  'HBL Bank': {
    accountTitle: 'EduConnect Educational Foundation',
    accountNo: 'PK42 HABB 0004 5179 0012 8801',
    bankDetail: 'Habib Bank Limited — Clifton Branch Karachi (Code 0451).',
  },
  'Meezan / IBFT': {
    accountTitle: 'EduConnect Educational Foundation',
    accountNo: 'PK19 MEZN 0002 1801 0449 1120',
    bankDetail: 'Meezan Bank Islamic IBFT · Upload bank transfer advice PDF or PNG.',
  },
};

export function FeesPanel({ user, meta, onRefreshDashboard }: FeesPanelProps) {
  const isFinance = user.role === 'accountant' || user.role === 'admin';
  const [challans, setChallans] = useState<FeeChallan[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Accountant/Admin Create Challan Form
  const [showCreate, setShowCreate] = useState(false);
  const [bulkMode, setBulkMode] = useState(false);
  const [targetStudentId, setTargetStudentId] = useState<number>(1);
  const [targetClassId, setTargetClassId] = useState<number>(meta.classes[0]?.id || 1);
  const [billingMonth, setBillingMonth] = useState('January 2027');
  const [dueDate, setDueDate] = useState('2027-01-15');
  const [tuitionFee, setTuitionFee] = useState(18500);
  const [labFee, setLabFee] = useState(1500);
  const [transportFee, setTransportFee] = useState(3000);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [lateFee, setLateFee] = useState(0);
  const [notes, setNotes] = useState('');

  // Parent Payment Proof Modal
  const [payChallan, setPayChallan] = useState<FeeChallan | null>(null);
  const [paymentChannel, setPaymentChannel] = useState<'JazzCash' | 'Easypaisa' | 'HBL Bank' | 'Meezan / IBFT'>('JazzCash');
  const [transactionRef, setTransactionRef] = useState('');
  const [paidAmount, setPaidAmount] = useState(0);
  const [submissionNotes, setSubmissionNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<{ fileName: string; mimeType: string; base64Data: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Rejection Reason Modal
  const [rejectingSubId, setRejectingSubId] = useState<number | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  async function loadFees() {
    try {
      const [feeRes, stuRes] = await Promise.all([
        apiFetch<{ challans: FeeChallan[] }>('/api/fees/challans'),
        isFinance ? apiFetch<{ students: StudentRecord[] }>('/api/students') : Promise.resolve({ students: [] }),
      ]);
      setChallans(feeRes.challans);
      if (stuRes.students.length > 0) {
        setStudents(stuRes.students);
        setTargetStudentId(stuRes.students[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load fee challans.');
    }
  }

  useEffect(() => {
    loadFees();
  }, []);

  async function handleCreateChallan(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      if (bulkMode) {
        const res = await apiFetch<{ message: string }>('/api/fees/challans/bulk', {
          method: 'POST',
          body: JSON.stringify({
            classId: targetClassId,
            billingMonth,
            dueDate,
            tuitionFee,
            labFee,
            transportFee,
            notes,
          }),
        });
        setNotice(res.message);
      } else {
        const res = await apiFetch<{ challanNumber: string }>('/api/fees/challans', {
          method: 'POST',
          body: JSON.stringify({
            studentId: targetStudentId,
            billingMonth,
            dueDate,
            tuitionFee,
            labFee,
            transportFee,
            discountAmount,
            lateFee,
            notes,
          }),
        });
        setNotice(`Challan ${res.challanNumber} issued and queued for parent notification.`);
      }
      setShowCreate(false);
      await loadFees();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create fee challan.');
    }
  }

  async function handleReceiptFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Receipt file exceeds 5 MB limit.');
      return;
    }
    const payload = await fileToBase64Payload(file);
    setReceiptFile(payload);
  }

  async function handleSubmitPaymentProof(e: FormEvent) {
    e.preventDefault();
    if (!payChallan) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/fees/challans/${payChallan.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          paymentChannel,
          transactionRef,
          paidAmount,
          receiptFile,
          submissionNotes,
        }),
      });
      setNotice(res.message);
      setPayChallan(null);
      setTransactionRef('');
      setReceiptFile(null);
      setSubmissionNotes('');
      await loadFees();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit receipt.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifySubmission(submissionId: number, decision: 'Verified' | 'Rejected', reason = '') {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string; webhook?: { detail: string } }>(
        `/api/fees/submissions/${submissionId}/verify`,
        {
          method: 'POST',
          body: JSON.stringify({ decision, rejectionReason: reason }),
        }
      );
      setNotice(`${res.message}${res.webhook ? ` (${res.webhook.detail})` : ''}`);
      setRejectingSubId(null);
      setRejectionReason('');
      await loadFees();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    }
  }

  async function handleTriggerOverdue() {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ count: number }>('/api/fees/trigger-overdue-reminders', { method: 'POST' });
      setNotice(`Generated ${res.count} overdue fee reminder event(s) in the n8n integration log.`);
      await loadFees();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not trigger overdue reminders.');
    }
  }

  const filtered = challans.filter((c) => statusFilter === 'All' || c.status === statusFilter);
  const totalPaid = challans.filter((c) => c.status === 'Paid').reduce((a, b) => a + b.total_amount, 0);
  const totalPending = challans.filter((c) => c.status !== 'Paid').reduce((a, b) => a + b.total_amount, 0);
  const chartData = [
    { category: 'Verified Paid', amount: totalPaid },
    {
      category: 'Under Review',
      amount: challans.filter((c) => c.status === 'Under Review').reduce((a, b) => a + b.total_amount, 0),
    },
    {
      category: 'Pending / Overdue',
      amount: challans
        .filter((c) => c.status === 'Pending' || c.status === 'Overdue' || c.status === 'Rejected')
        .reduce((a, b) => a + b.total_amount, 0),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Fee Challans & Payment Verification</h2>
          <p className="text-sm text-slate-600">
            {isFinance
              ? 'Generate monthly challans, verify uploaded parent receipts, and track real-time school collections.'
              : 'View challans, follow JazzCash / Easypaisa / HBL / IBFT payment instructions, upload receipts, and download verified PDF receipts.'}
          </p>
        </div>
        {isFinance && (
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={handleTriggerOverdue}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-[#172554] hover:bg-slate-50 whitespace-nowrap"
            >
              <BellRing className="w-3.5 h-3.5 text-amber-600" />
              <span>Send Overdue Alerts</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{showCreate ? 'Close Generator' : 'Issue Fee Challan'}</span>
            </button>
          </div>
        )}
      </div>

      {error && <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">{error}</div>}
      {notice && <div className="p-3.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-sm">{notice}</div>}

      {/* Finance Analytics Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#172554]">Ledger Totals</h3>
            <p className="text-xs text-slate-500 mb-4">Only verified payments count toward settled revenue</p>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between py-2 border-b border-slate-100">
              <span className="text-xs font-medium text-slate-600">Verified & Paid</span>
              <span className="text-base font-bold font-mono text-[#0D9488] tabular-nums">
                PKR {totalPaid.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-slate-100">
              <span className="text-xs font-medium text-slate-600">Unsettled / Pending Review</span>
              <span className="text-base font-bold font-mono text-[#172554] tabular-nums">
                PKR {totalPending.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-xs font-medium text-slate-600">Challans in Scope</span>
              <span className="text-sm font-semibold font-mono text-slate-800 tabular-nums">{challans.length}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-[#172554] mb-1">Fee Status Breakdown (PKR)</h3>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Bar dataKey="amount" name="Amount (PKR)" fill="#172554" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Create Challan Form */}
      {showCreate && isFinance && (
        <form onSubmit={handleCreateChallan} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-base font-bold text-[#172554]">Generate Monthly Fee Challan</h3>
            <div className="inline-flex p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setBulkMode(false)}
                className={`px-3 py-1 text-xs font-semibold rounded-md ${
                  !bulkMode ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
                }`}
              >
                Single Student
              </button>
              <button
                type="button"
                onClick={() => setBulkMode(true)}
                className={`px-3 py-1 text-xs font-semibold rounded-md ${
                  bulkMode ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
                }`}
              >
                Whole Class (Bulk)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {!bulkMode ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Student *</label>
                <select
                  value={targetStudentId}
                  onChange={(e) => setTargetStudentId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name} ({st.roll_number})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Target Class *</label>
                <select
                  value={targetClassId}
                  onChange={(e) => setTargetClassId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {meta.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Billing Month *</label>
              <input
                required
                value={billingMonth}
                onChange={(e) => setBillingMonth(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date *</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tuition Fee (PKR)</label>
              <input
                type="number"
                min={0}
                value={tuitionFee}
                onChange={(e) => setTuitionFee(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Lab / STEM Fee</label>
              <input
                type="number"
                min={0}
                value={labFee}
                onChange={(e) => setLabFee(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Transport Fee</label>
              <input
                type="number"
                min={0}
                value={transportFee}
                onChange={(e) => setTransportFee(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            {!bulkMode && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Discount (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Late Fee (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={lateFee}
                    onChange={(e) => setLateFee(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between pt-2">
            <div className="text-sm font-semibold text-[#172554] font-mono tabular-nums">
              Net Total: PKR{' '}
              {Math.max(
                0,
                tuitionFee + labFee + transportFee + (bulkMode ? 0 : lateFee - discountAmount)
              ).toLocaleString()}
            </div>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#172554] hover:bg-[#1E3A8A] text-white"
            >
              {bulkMode ? 'Generate Bulk Challans' : 'Issue Challan'}
            </button>
          </div>
        </form>
      )}

      {/* Challans List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#172554]">Fee Challans & Submissions</h3>
          <div className="inline-flex p-1 bg-slate-100 rounded-lg gap-1 overflow-x-auto">
            {['All', 'Pending', 'Under Review', 'Overdue', 'Paid', 'Rejected'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                  statusFilter === st ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-200">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">No fee challans match this filter.</div>
          ) : (
            filtered.map((ch) => {
              const verifiedSub = ch.submissions.find((s) => s.status === 'Verified');
              const latestSub = ch.submissions[0];
              return (
                <div key={ch.id} className="p-5 space-y-3 hover:bg-slate-50/60">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-xs font-bold text-[#172554]">{ch.challan_number}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-sm font-semibold text-slate-900">{ch.student_name}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs text-slate-500">{ch.class_name}</span>
                        <span className="text-slate-300">·</span>
                        <StatusLabel status={ch.status} />
                      </div>
                      <div className="text-xs text-slate-500 mt-1 tabular-nums">
                        {ch.billing_month} · Due {ch.due_date} · Tuition PKR {ch.tuition_fee.toLocaleString()} + Lab{' '}
                        {ch.lab_fee.toLocaleString()} + Transport {ch.transport_fee.toLocaleString()}
                        {ch.discount_amount > 0 ? ` − Discount ${ch.discount_amount.toLocaleString()}` : ''}
                        {ch.late_fee > 0 ? ` + Late Fee ${ch.late_fee.toLocaleString()}` : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="text-base font-bold font-mono text-[#172554] tabular-nums">
                          PKR {ch.total_amount.toLocaleString()}
                        </div>
                      </div>

                      {ch.status === 'Paid' ? (
                        <button
                          type="button"
                          onClick={() => downloadFeeReceiptPdf(ch, verifiedSub)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>PDF Receipt</span>
                        </button>
                      ) : (
                        (user.role === 'parent' || user.role === 'student') &&
                        ch.status !== 'Under Review' && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayChallan(ch);
                              setPaidAmount(ch.total_amount);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#172554] hover:bg-[#1E3A8A] text-white whitespace-nowrap"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Pay & Upload Receipt</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Submission Review Row */}
                  {latestSub && (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-800">
                          {latestSub.payment_channel} · Ref:{' '}
                          <span className="font-mono text-[#172554]">{latestSub.transaction_ref}</span> · Paid PKR{' '}
                          {latestSub.paid_amount.toLocaleString()}
                        </div>
                        <div className="text-slate-500">
                          Submitted by {latestSub.submitted_by_name} · Receipt: {latestSub.receipt_file_name}
                          {latestSub.rejection_reason ? ` · Rejection Reason: ${latestSub.rejection_reason}` : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <StatusLabel status={latestSub.status} />
                        {!latestSub.receipt_file_name.startsWith('hbl_nov') &&
                          !latestSub.receipt_file_name.startsWith('easypaisa_dec') && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadProtectedFile(
                                  `/api/fees/receipts/${latestSub.id}`,
                                  latestSub.receipt_file_name
                                )
                              }
                              className="px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                            >
                              Download Proof
                            </button>
                          )}
                        {isFinance && latestSub.status === 'Under Review' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleVerifySubmission(latestSub.id, 'Verified')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white font-semibold"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Verify Payment</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectingSubId(latestSub.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Parent Payment Instructions & Receipt Upload Modal */}
      {payChallan && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitPaymentProof}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-lg max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-[#172554]">Submit Fee Payment Proof</h3>
                <p className="text-xs text-slate-500 font-mono">
                  {payChallan.challan_number} · PKR {payChallan.total_amount.toLocaleString()}
                </p>
              </div>
              <button type="button" onClick={() => setPayChallan(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Select Payment Channel</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['JazzCash', 'Easypaisa', 'HBL Bank', 'Meezan / IBFT'] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setPaymentChannel(ch)}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border ${
                      paymentChannel === ch
                        ? 'border-[#0D9488] bg-teal-50 text-[#172554]'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>

            {/* Channel Payment Instructions */}
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="font-bold text-[#172554]">{paymentChannel} Transfer Instructions</div>
              <div>Account Title: {PAYMENT_INSTRUCTIONS[paymentChannel].accountTitle}</div>
              <div className="font-mono font-semibold text-slate-900">
                Account / Wallet: {PAYMENT_INSTRUCTIONS[paymentChannel].accountNo}
              </div>
              <div className="text-slate-600">{PAYMENT_INSTRUCTIONS[paymentChannel].bankDetail}</div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Transaction Reference ID *</label>
                <input
                  required
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder="e.g. TID-98412055"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Amount Paid (PKR) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Upload Payment Receipt (PNG, JPEG, PDF) *</label>
              <label className="flex items-center justify-between p-3 border border-dashed border-slate-300 rounded-lg cursor-pointer hover:border-[#0D9488]">
                <span className="text-xs text-slate-600 truncate">
                  {receiptFile ? `Selected: ${receiptFile.fileName}` : 'Choose receipt screenshot or bank PDF (max 5 MB)'}
                </span>
                <FileUp className="w-4 h-4 text-[#0D9488] shrink-0" />
                <input type="file" accept=".png,.jpg,.jpeg,.pdf" onChange={handleReceiptFile} className="hidden" />
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
              <input
                value={submissionNotes}
                onChange={(e) => setSubmissionNotes(e.target.value)}
                placeholder="Sender name or branch details"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Submitting sets status to <strong>Under Review</strong>. The challan is marked Paid only after Accountant verification.
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayChallan(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white"
              >
                {submitting ? 'Uploading...' : 'Submit for Verification'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Accountant Reject Reason Modal */}
      {rejectingSubId && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg">
            <h3 className="text-base font-bold text-[#172554]">Reject Payment Submission</h3>
            <p className="text-xs text-slate-600">
              Provide a clear reason (e.g., unreadable receipt or mismatched reference ID) so the parent can resubmit.
            </p>
            <textarea
              rows={3}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="Enter rejection reason..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectingSubId(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleVerifySubmission(rejectingSubId, 'Rejected', rejectionReason)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
