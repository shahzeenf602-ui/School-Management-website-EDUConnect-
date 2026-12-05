import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  AreaChart,
  Area,
  Legend,
} from 'recharts';
import { ArrowRight, BookOpen, CalendarCheck2, CreditCard, FileCheck2, Megaphone, Users } from 'lucide-react';
import type { DashboardData, User } from '../types.ts';

interface OverviewDashboardProps {
  user: User;
  data: DashboardData | null;
  loading: boolean;
  onNavigate: (tab: string) => void;
}

export function OverviewDashboard({ user, data, loading, onNavigate }: OverviewDashboardProps) {
  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 h-28 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 h-80 animate-pulse" />
          <div className="bg-white border border-slate-200 rounded-xl p-6 h-80 animate-pulse" />
        </div>
      </div>
    );
  }

  const attTotal = data.attendanceSummary.total || 0;
  const attPresent = (data.attendanceSummary.present || 0) + (data.attendanceSummary.late || 0);
  const attRate = attTotal > 0 ? ((attPresent / attTotal) * 100).toFixed(1) : '0.0';

  const roleSubtitle: Record<User['role'], string> = {
    admin: 'Campus-wide enrollment, attendance, fee verification, and workflow health.',
    teacher: 'Your assigned class attendance, assessment grading, and classroom notices.',
    accountant: 'Fee challan issuance, receipt verification queue, and monthly collections.',
    parent: 'Your children’s daily attendance, upcoming challans, results, and admissions.',
    student: 'Your personal attendance record, published assessment scores, and homework.',
  };

  return (
    <div className="space-y-6">
      {/* Contextual Welcome Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#0D9488] mb-1">
            {user.role.charAt(0).toUpperCase() + user.role.slice(1)} Workspace · Academic Year 2026–2027
          </p>
          <h2 className="text-2xl font-bold text-[#172554]">Welcome back, {user.full_name}</h2>
          <p className="text-sm text-slate-600 mt-1">{roleSubtitle[user.role]}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {(user.role === 'teacher' || user.role === 'admin') && (
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#172554] hover:bg-[#1E3A8A] text-white transition-colors whitespace-nowrap"
            >
              Mark Attendance
            </button>
          )}
          {(user.role === 'parent' || user.role === 'admin') && (
            <button
              type="button"
              onClick={() => onNavigate('admissions')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white transition-colors whitespace-nowrap"
            >
              {user.role === 'admin' ? 'Review Admissions' : 'Apply for Admission'}
            </button>
          )}
          {user.role === 'accountant' && (
            <button
              type="button"
              onClick={() => onNavigate('fees')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white transition-colors whitespace-nowrap"
            >
              Verify Pending Receipts
            </button>
          )}
          {user.role === 'student' && (
            <button
              type="button"
              onClick={() => onNavigate('gradebook')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#172554] hover:bg-[#1E3A8A] text-white transition-colors whitespace-nowrap"
            >
              View Report Card
            </button>
          )}
        </div>
      </div>

      {/* 4-Column KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-2">
            <span>{user.role === 'parent' ? 'Linked Children' : user.role === 'student' ? 'Active Enrollment' : 'Students in Scope'}</span>
            <Users className="w-4 h-4 text-[#172554]" />
          </div>
          <div className="text-2xl font-bold text-[#172554] font-mono tabular-nums">{data.totalStudents}</div>
          <div className="text-xs text-slate-500 mt-1">Active academic roster</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-2">
            <span>Attendance Rate</span>
            <CalendarCheck2 className="w-4 h-4 text-[#0D9488]" />
          </div>
          <div className="text-2xl font-bold text-[#0D9488] font-mono tabular-nums">{attRate}%</div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {data.attendanceSummary.present || 0} present · {data.attendanceSummary.absent || 0} absent
          </div>
        </div>

        {data.feeSummary ? (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-2">
              <span>{user.role === 'accountant' || user.role === 'admin' ? 'Verified Fee Revenue' : 'Outstanding Dues'}</span>
              <CreditCard className="w-4 h-4 text-[#172554]" />
            </div>
            <div className="text-2xl font-bold text-[#172554] font-mono tabular-nums">
              PKR{' '}
              {(user.role === 'accountant' || user.role === 'admin'
                ? data.feeSummary.paid_amount
                : data.feeSummary.outstanding_amount
              ).toLocaleString()}
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              {data.feeSummary.pending_verifications || 0} awaiting verification · {data.feeSummary.overdue_count || 0} overdue
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-2">
              <span>Graded Assessments</span>
              <BookOpen className="w-4 h-4 text-[#172554]" />
            </div>
            <div className="text-2xl font-bold text-[#172554] font-mono tabular-nums">
              {data.academicSummary.graded_count || 0}
            </div>
            <div className="text-xs text-slate-500 mt-1">Published & draft entries</div>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-2">
            <span>Academic Average</span>
            <FileCheck2 className="w-4 h-4 text-[#A78BFA]" />
          </div>
          <div className="text-2xl font-bold text-[#172554] font-mono tabular-nums">
            {data.academicSummary.avg_pct !== null ? `${data.academicSummary.avg_pct}%` : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {data.unreadAnnouncements} unread notices
            {data.pendingAdmissions > 0 ? ` · ${data.pendingAdmissions} admissions` : ''}
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Attendance Trend */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-[#172554]">Daily Attendance Trend</h3>
              <p className="text-xs text-slate-500">Present, Late, and Absent counts across recent sessions</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="text-xs font-semibold text-[#0D9488] hover:text-[#0F766E] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>Open Register</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full">
            {data.attendanceTrend.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                No attendance logs recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.attendanceTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="present" name="Present" stroke="#0D9488" fill="#0D9488" fillOpacity={0.18} />
                  <Area type="monotone" dataKey="late" name="Late" stroke="#A78BFA" fill="#A78BFA" fillOpacity={0.22} />
                  <Area type="monotone" dataKey="absent" name="Absent" stroke="#E11D48" fill="#E11D48" fillOpacity={0.14} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Subject Performance or Fee Collection */}
        {user.role === 'accountant' || (data.feeByMonth.length > 0 && user.role === 'admin') ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-[#172554]">Monthly Fee Collection vs Pending</h3>
                <p className="text-xs text-slate-500">Verified revenue compared with unverified or pending challans (PKR)</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('fees')}
                className="text-xs font-semibold text-[#0D9488] hover:text-[#0F766E] inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>Fee Ledger</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.feeByMonth}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="collected" name="Verified Paid" fill="#0D9488" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="pending" name="Pending / Review" fill="#172554" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-[#172554]">Subject-Wise Academic Performance</h3>
                <p className="text-xs text-slate-500">Average percentage across published assessments</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('gradebook')}
                className="text-xs font-semibold text-[#0D9488] hover:text-[#0F766E] inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>Open Gradebook</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-64 w-full">
              {data.subjectBreakdown.length === 0 ? (
                <div className="h-full flex items-center justify-center text-sm text-slate-500">
                  No published assessment marks available yet.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.subjectBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="subject" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip />
                    <Bar dataKey="average" name="Average %" fill="#A78BFA" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Action Shortcuts Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#172554]/5 flex items-center justify-center text-[#172554]">
            <Megaphone className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#172554]">
              You have {data.unreadAnnouncements} unread school or class announcement{data.unreadAnnouncements === 1 ? '' : 's'}
            </p>
            <p className="text-xs text-slate-500">Stay synced with exam schedules, fee deadlines, and class circulars.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('announcements')}
          className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 text-[#172554] hover:bg-slate-50 transition-colors whitespace-nowrap"
        >
          View Announcements
        </button>
      </div>
    </div>
  );
}
