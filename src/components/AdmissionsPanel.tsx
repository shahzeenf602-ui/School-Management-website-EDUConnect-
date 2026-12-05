import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Check, Download, FileUp, Plus, Search } from 'lucide-react';
import { apiFetch, downloadProtectedFile, fileToBase64Payload } from '../lib/api.ts';
import type { AdmissionRecord, MetaData, User } from '../types.ts';
import { StatusLabel } from './StatusText.tsx';

interface AdmissionsPanelProps {
  user: User;
  meta: MetaData;
  onRefreshDashboard: () => void;
}

export function AdmissionsPanel({ user, meta, onRefreshDashboard }: AdmissionsPanelProps) {
  const [admissions, setAdmissions] = useState<AdmissionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [showForm, setShowForm] = useState(user.role === 'parent');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Parent Application Form
  const [parentName, setParentName] = useState(user.full_name);
  const [parentEmail, setParentEmail] = useState(user.email);
  const [parentPhone, setParentPhone] = useState(user.phone || '+92-300-0000000');
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [phoneOtpInput, setPhoneOtpInput] = useState('');
  const [phoneVerified, setPhoneVerified] = useState(Boolean(user.phone));
  const [address, setAddress] = useState(user.address || '');
  const [childName, setChildName] = useState('');
  const [childDob, setChildDob] = useState('');
  const [childGender, setChildGender] = useState('Female');
  const [applyingGrade, setApplyingGrade] = useState('Grade 6');
  const [previousSchool, setPreviousSchool] = useState('');
  const [medicalNotes, setMedicalNotes] = useState('');
  const [uploadedDocs, setUploadedDocs] = useState<
    Array<{ docType: string; fileName: string; mimeType: string; base64Data: string }>
  >([]);
  const [submitting, setSubmitting] = useState(false);

  // Admin Review State
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [reviewStatus, setReviewStatus] = useState<'Under Verification' | 'Approved' | 'Rejected'>('Approved');
  const [adminRemarks, setAdminRemarks] = useState('');
  const [assignClassId, setAssignClassId] = useState<number>(meta.classes[0]?.id || 1);

  async function loadAdmissions() {
    setLoading(true);
    try {
      const res = await apiFetch<{ admissions: AdmissionRecord[] }>('/api/admissions');
      setAdmissions(res.admissions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admissions.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAdmissions();
  }, []);

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>, docType: string) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('File exceeds 5 MB limit.');
      return;
    }
    try {
      const payload = await fileToBase64Payload(file);
      setUploadedDocs((prev) => [...prev.filter((d) => d.docType !== docType), { docType, ...payload }]);
      setError(null);
    } catch {
      setError('Could not read selected file.');
    }
  }

  async function handleSubmitApplication(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!phoneVerified) {
      setError('Please complete contact number verification first.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ applicationNumber: string; webhook: { detail: string } }>('/api/admissions', {
        method: 'POST',
        body: JSON.stringify({
          parentName,
          parentEmail,
          parentPhone,
          phoneVerified,
          address,
          childName,
          childDob,
          childGender,
          applyingGrade,
          previousSchool,
          medicalNotes,
          documents: uploadedDocs,
        }),
      });
      setNotice(`Application ${res.applicationNumber} submitted. Event status: ${res.webhook.detail}`);
      setChildName('');
      setChildDob('');
      setPreviousSchool('');
      setMedicalNotes('');
      setUploadedDocs([]);
      await loadAdmissions();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit admission application.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdminReview(e: FormEvent) {
    e.preventDefault();
    if (!reviewingId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string; enrolledStudentId?: number; webhook?: { detail: string } }>(
        `/api/admissions/${reviewingId}/review`,
        {
          method: 'POST',
          body: JSON.stringify({
            status: reviewStatus,
            adminRemarks,
            assignClassId: reviewStatus === 'Approved' ? assignClassId : undefined,
          }),
        }
      );
      setNotice(
        `${res.message}${res.enrolledStudentId ? ' Student automatically added to class roster.' : ''}${
          res.webhook ? ` (${res.webhook.detail})` : ''
        }`
      );
      setReviewingId(null);
      setAdminRemarks('');
      await loadAdmissions();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review action failed.');
    }
  }

  const filtered = admissions.filter((a) => {
    const matchSearch =
      a.application_number.toLowerCase().includes(search.toLowerCase()) ||
      a.child_name.toLowerCase().includes(search.toLowerCase()) ||
      a.parent_name.toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === 'All' || a.status === statusFilter;
    return matchSearch && matchStatus;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Admissions & Parent Portal</h2>
          <p className="text-sm text-slate-600">
            {user.role === 'admin'
              ? 'Verify documents, approve applications into active class rosters, or reject with remarks.'
              : 'Submit admission applications with supporting documents and track real-time review status.'}
          </p>
        </div>
        {(user.role === 'parent' || user.role === 'admin') && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'Hide Application Form' : 'New Admission Application'}</span>
          </button>
        )}
      </div>

      {error && <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">{error}</div>}
      {notice && <div className="p-3.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-sm">{notice}</div>}

      {showForm && (
        <form onSubmit={handleSubmitApplication} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="pb-4 border-b border-slate-200">
            <h3 className="text-base font-bold text-[#172554]">Admission Application Form</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              All fields marked required are persisted permanently and generate a unique ADM-2026 tracking ID.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Guardian Full Name *</label>
              <input
                type="text"
                required
                value={parentName}
                onChange={(e) => setParentName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Guardian Email *</label>
              <input
                type="email"
                required
                value={parentEmail}
                onChange={(e) => setParentEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Contact Phone & Verification *</label>
              <div className="flex gap-2">
                <input
                  type="tel"
                  required
                  value={parentPhone}
                  onChange={(e) => {
                    setParentPhone(e.target.value);
                    setPhoneVerified(false);
                  }}
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (parentPhone.trim().length >= 8) {
                      setPhoneOtpSent(true);
                    }
                  }}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 ${
                    phoneVerified
                      ? 'bg-teal-50 text-[#0D9488] border border-teal-200'
                      : 'bg-[#172554] text-white hover:bg-[#1E3A8A]'
                  }`}
                >
                  {phoneVerified ? 'Verified' : 'Verify'}
                </button>
              </div>
              {phoneOtpSent && !phoneVerified && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Enter 4-digit code (4821)"
                    value={phoneOtpInput}
                    onChange={(e) => setPhoneOtpInput(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (phoneOtpInput.trim() === '4821') {
                        setPhoneVerified(true);
                        setPhoneOtpSent(false);
                      } else {
                        setError('Enter verification code 4821 to confirm contact number.');
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold bg-[#0D9488] text-white rounded-md"
                  >
                    Confirm
                  </button>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Residential Address *</label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="House/Apartment, Block, City"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Child Full Name *</label>
              <input
                type="text"
                required
                value={childName}
                onChange={(e) => setChildName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Date of Birth *</label>
              <input
                type="date"
                required
                value={childDob}
                onChange={(e) => setChildDob(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Gender *</label>
              <select
                value={childGender}
                onChange={(e) => setChildGender(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="Female">Female</option>
                <option value="Male">Male</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Applying Grade *</label>
              <select
                value={applyingGrade}
                onChange={(e) => setApplyingGrade(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10'].map(
                  (g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  )
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Previous School</label>
              <input
                type="text"
                value={previousSchool}
                onChange={(e) => setPreviousSchool(e.target.value)}
                placeholder="Optional if Grade 1"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Medical / Allergy Notes</label>
              <input
                type="text"
                value={medicalNotes}
                onChange={(e) => setMedicalNotes(e.target.value)}
                placeholder="None or specify conditions"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            {['Birth Certificate', 'Previous Report Card', 'Guardian National ID'].map((docType) => {
              const attached = uploadedDocs.find((d) => d.docType === docType);
              return (
                <label
                  key={docType}
                  className="flex flex-col justify-between p-4 border border-dashed border-slate-300 rounded-lg hover:border-[#0D9488] cursor-pointer bg-slate-50/70"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-[#172554]">{docType}</span>
                    <FileUp className="w-4 h-4 text-[#0D9488]" />
                  </div>
                  <span className="text-xs text-slate-500 truncate">
                    {attached ? `Attached: ${attached.fileName}` : 'PDF, PNG, or JPEG (max 5 MB)'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    onChange={(e) => handleFileSelect(e, docType)}
                    className="hidden"
                  />
                </label>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 text-sm font-semibold rounded-lg bg-[#172554] hover:bg-[#1E3A8A] disabled:opacity-60 text-white transition-colors"
            >
              {submitting ? 'Submitting Application...' : 'Submit Admission Application'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search application #, child, or parent..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {['All', 'Pending Review', 'Under Verification', 'Approved', 'Rejected'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  statusFilter === st ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Application #</th>
                <th className="py-3 px-4">Applicant Child</th>
                <th className="py-3 px-4">Guardian</th>
                <th className="py-3 px-4">Documents</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Remarks</th>
                {user.role === 'admin' && <th className="py-3 px-4 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Loading admission applications...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No admission applications match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((adm) => (
                  <tr key={adm.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#172554] whitespace-nowrap">
                      {adm.application_number}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{adm.child_name}</div>
                      <div className="text-xs text-slate-500">
                        {adm.applying_grade} · DOB {adm.child_dob}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-slate-900">{adm.parent_name}</div>
                      <div className="text-xs text-slate-500">{adm.parent_phone}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      {adm.documents.length === 0 ? (
                        <span className="text-xs text-slate-400">None attached</span>
                      ) : (
                        <div className="flex flex-col gap-1">
                          {adm.documents.map((doc) => (
                            <button
                              key={doc.id}
                              type="button"
                              onClick={() => downloadProtectedFile(`/api/admissions/documents/${doc.id}`, doc.file_name)}
                              className="inline-flex items-center gap-1 text-xs text-[#0D9488] hover:underline text-left"
                            >
                              <Download className="w-3 h-3 shrink-0" />
                              <span className="truncate max-w-[160px]">{doc.doc_type}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusLabel status={adm.status} />
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 max-w-xs">{adm.admin_remarks || '—'}</td>
                    {user.role === 'admin' && (
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setReviewingId(adm.id);
                            setAdminRemarks(adm.admin_remarks || '');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 text-[#172554] hover:bg-slate-100"
                        >
                          Review
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin Review Drawer / Modal */}
      {reviewingId && user.role === 'admin' && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleAdminReview} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg">
            <h3 className="text-lg font-bold text-[#172554]">Review Admission Application</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Decision Status</label>
              <select
                value={reviewStatus}
                onChange={(e) => setReviewStatus(e.target.value as 'Under Verification' | 'Approved' | 'Rejected')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="Under Verification">Under Verification</option>
                <option value="Approved">Approved (Auto-Enroll Student)</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>
            {reviewStatus === 'Approved' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Assign Class & Section</label>
                <select
                  value={assignClassId}
                  onChange={(e) => setAssignClassId(Number(e.target.value))}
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
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Admin Remarks</label>
              <textarea
                rows={3}
                value={adminRemarks}
                onChange={(e) => setAdminRemarks(e.target.value)}
                placeholder="Document notes or placement comments..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReviewingId(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Review</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
