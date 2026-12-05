import { useEffect, useState, type FormEvent } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarCheck2, History } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { AttendanceAuditLog, AttendanceRecord, MetaData, StudentRecord, User } from '../types.ts';
import { StatusLabel } from './StatusText.tsx';

interface AttendancePanelProps {
  user: User;
  meta: MetaData;
  onRefreshDashboard: () => void;
}

export function AttendancePanel({ user, meta, onRefreshDashboard }: AttendancePanelProps) {
  const canMark = user.role === 'teacher' || user.role === 'admin';
  const availableClasses =
    user.role === 'teacher' && meta.assignedClassIds
      ? meta.classes.filter((c) => meta.assignedClassIds!.includes(c.id))
      : meta.classes;

  const [selectedClassId, setSelectedClassId] = useState<number>(availableClasses[0]?.id || meta.classes[0]?.id || 1);
  const [selectedDate, setSelectedDate] = useState('2026-12-04');
  const [roster, setRoster] = useState<StudentRecord[]>([]);
  const [registerMap, setRegisterMap] = useState<Record<number, { status: 'Present' | 'Absent' | 'Late' | 'Excused'; remarks: string }>>({});
  const [changeReason, setChangeReason] = useState('');

  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AttendanceAuditLog[]>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadAttendanceData() {
    try {
      const attRes = await apiFetch<{ records: AttendanceRecord[]; auditLogs: AttendanceAuditLog[] }>('/api/attendance');
      setRecords(attRes.records);
      setAuditLogs(attRes.auditLogs);

      if (canMark && selectedClassId) {
        const stuRes = await apiFetch<{ students: StudentRecord[] }>(`/api/students?classId=${selectedClassId}`);
        setRoster(stuRes.students);

        const existingForDay = attRes.records.filter(
          (r) => r.class_id === selectedClassId && r.attendance_date === selectedDate
        );
        const nextMap: Record<number, { status: 'Present' | 'Absent' | 'Late' | 'Excused'; remarks: string }> = {};
        for (const st of stuRes.students) {
          const found = existingForDay.find((r) => r.student_id === st.id);
          nextMap[st.id] = {
            status: found ? found.status : 'Present',
            remarks: found ? found.remarks : '',
          };
        }
        setRegisterMap(nextMap);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load attendance.');
    }
  }

  useEffect(() => {
    loadAttendanceData();
  }, [selectedClassId, selectedDate]);

  async function handleSaveAttendance(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const entries = roster.map((st) => ({
        studentId: st.id,
        status: registerMap[st.id]?.status || 'Present',
        remarks: registerMap[st.id]?.remarks || '',
      }));
      const res = await apiFetch<{ message: string; absenceEventsGenerated: number }>('/api/attendance', {
        method: 'POST',
        body: JSON.stringify({
          classId: selectedClassId,
          date: selectedDate,
          entries,
          changeReason,
        }),
      });
      setNotice(
        `${res.message}${
          res.absenceEventsGenerated > 0
            ? ` Queued ${res.absenceEventsGenerated} guardian absence notification event(s) for n8n.`
            : ''
        }`
      );
      setChangeReason('');
      await loadAttendanceData();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save attendance.');
    } finally {
      setSaving(false);
    }
  }

  const filteredRecords = records.filter((r) => statusFilter === 'All' || r.status === statusFilter);
  const summaryData = [
    { name: 'Present', count: records.filter((r) => r.status === 'Present').length },
    { name: 'Absent', count: records.filter((r) => r.status === 'Absent').length },
    { name: 'Late', count: records.filter((r) => r.status === 'Late').length },
    { name: 'Excused', count: records.filter((r) => r.status === 'Excused').length },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#172554]">Attendance Management & Audit Trail</h2>
        <p className="text-sm text-slate-600">
          {canMark
            ? 'Mark daily registers for assigned classes with duplicate prevention, audit logging, and automatic guardian absence alerts.'
            : 'View verified attendance history, breakdown analytics, and register modification logs.'}
        </p>
      </div>

      {error && <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">{error}</div>}
      {notice && <div className="p-3.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-sm">{notice}</div>}

      {/* Daily Register Marking Form */}
      {canMark && (
        <form onSubmit={handleSaveAttendance} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-slate-200">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Class</label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(Number(e.target.value))}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {availableClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Attendance Date</label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Update Reason (for Audit Log)</label>
                <input
                  type="text"
                  value={changeReason}
                  onChange={(e) => setChangeReason(e.target.value)}
                  placeholder="Optional reason when correcting a status"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg w-64"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = { ...registerMap };
                for (const st of roster) {
                  next[st.id] = { status: 'Present', remarks: next[st.id]?.remarks || '' };
                }
                setRegisterMap(next);
              }}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 text-[#172554] hover:bg-slate-50 whitespace-nowrap"
            >
              Mark All Present
            </button>
          </div>

          {roster.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500">
              No students enrolled in this class yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Roll #</th>
                    <th className="py-2.5 px-4">Student</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {roster.map((st) => {
                    const current = registerMap[st.id]?.status || 'Present';
                    return (
                      <tr key={st.id}>
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-[#172554]">{st.roll_number}</td>
                        <td className="py-3 px-4 font-medium text-slate-900">{st.full_name}</td>
                        <td className="py-3 px-4">
                          <div className="inline-flex p-1 bg-slate-100 rounded-lg gap-1">
                            {(['Present', 'Absent', 'Late', 'Excused'] as const).map((statusOpt) => (
                              <button
                                key={statusOpt}
                                type="button"
                                onClick={() =>
                                  setRegisterMap((prev) => ({
                                    ...prev,
                                    [st.id]: { status: statusOpt, remarks: prev[st.id]?.remarks || '' },
                                  }))
                                }
                                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                                  current === statusOpt
                                    ? statusOpt === 'Absent'
                                      ? 'bg-rose-600 text-white'
                                      : statusOpt === 'Present'
                                      ? 'bg-[#0D9488] text-white'
                                      : 'bg-[#172554] text-white'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {statusOpt}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <input
                            type="text"
                            value={registerMap[st.id]?.remarks || ''}
                            onChange={(e) =>
                              setRegisterMap((prev) => ({
                                ...prev,
                                [st.id]: { status: current, remarks: e.target.value },
                              }))
                            }
                            placeholder="Optional note..."
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {roster.length > 0 && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#172554] hover:bg-[#1E3A8A] disabled:opacity-60 text-white"
              >
                <CalendarCheck2 className="w-4 h-4" />
                <span>{saving ? 'Saving Register...' : 'Save Daily Attendance'}</span>
              </button>
            </div>
          )}
        </form>
      )}

      {/* Attendance Summary Chart + History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-base font-bold text-[#172554] mb-1">Attendance Distribution</h3>
          <p className="text-xs text-slate-500 mb-4">Cumulative counts across visible records</p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summaryData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Bar dataKey="count" name="Days" fill="#0D9488" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#172554]">Attendance History</h3>
            <div className="inline-flex p-1 bg-slate-100 rounded-lg gap-1">
              {['All', 'Present', 'Absent', 'Late', 'Excused'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                    statusFilter === st ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 sticky top-0">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Student</th>
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">{rec.attendance_date}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {rec.student_name} <span className="text-xs text-slate-400 font-mono">{rec.roll_number}</span>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{rec.class_name}</td>
                    <td className="py-2.5 px-4">
                      <StatusLabel status={rec.status} />
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{rec.remarks || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Audit Trail */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center gap-2">
          <History className="w-4 h-4 text-[#172554]" />
          <h3 className="text-sm font-bold text-[#172554]">Attendance Change Audit Trail</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Student</th>
                <th className="py-2.5 px-4">Transition</th>
                <th className="py-2.5 px-4">Changed By</th>
                <th className="py-2.5 px-4">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    No attendance audit entries recorded.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono text-slate-700">{log.attendance_date}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{log.student_name}</td>
                    <td className="py-2.5 px-4 font-medium text-[#172554]">
                      {log.previous_status ? `${log.previous_status} → ${log.new_status}` : `Initial: ${log.new_status}`}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{log.changed_by_name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{log.change_reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
