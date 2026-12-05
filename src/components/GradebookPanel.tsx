import { useEffect, useState, type FormEvent } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Award, Download, Eye, EyeOff, Plus, Settings2 } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { downloadReportCardPdf } from '../lib/pdf.ts';
import type { AssessmentItem, AssessmentMark, GradingRule, MetaData, StudentRecord, User } from '../types.ts';

interface GradebookPanelProps {
  user: User;
  meta: MetaData;
  onRefreshDashboard: () => void;
}

export function GradebookPanel({ user, meta, onRefreshDashboard }: GradebookPanelProps) {
  const canEdit = user.role === 'teacher' || user.role === 'admin';
  const availableClasses =
    user.role === 'teacher' && meta.assignedClassIds
      ? meta.classes.filter((c) => meta.assignedClassIds!.includes(c.id))
      : meta.classes;

  const [assessments, setAssessments] = useState<AssessmentItem[]>([]);
  const [marks, setMarks] = useState<AssessmentMark[]>([]);
  const [rules, setRules] = useState<GradingRule[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<number | null>(null);
  const [marksDraft, setMarksDraft] = useState<Record<number, { obtained: number; remarks: string }>>({});
  const [showCreate, setShowCreate] = useState(false);
  const [showRulesEditor, setShowRulesEditor] = useState(false);

  // Create assessment form
  const [classId, setClassId] = useState<number>(availableClasses[0]?.id || meta.classes[0]?.id || 1);
  const [subjectId, setSubjectId] = useState<number>(meta.subjects[0]?.id || 1);
  const [title, setTitle] = useState('');
  const [assessmentType, setAssessmentType] = useState<'Quiz' | 'Test' | 'Assignment' | 'Midterm' | 'Final'>('Quiz');
  const [assessmentDate, setAssessmentDate] = useState('2026-12-08');
  const [maxMarks, setMaxMarks] = useState(50);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadGradebook() {
    try {
      const [assRes, rulesRes, stuRes] = await Promise.all([
        apiFetch<{ assessments: AssessmentItem[]; marks: AssessmentMark[] }>('/api/academics/assessments'),
        apiFetch<{ rules: GradingRule[] }>('/api/academics/grading-rules'),
        apiFetch<{ students: StudentRecord[] }>('/api/students'),
      ]);
      setAssessments(assRes.assessments);
      setMarks(assRes.marks);
      setRules(rulesRes.rules);
      setStudents(stuRes.students);
      if (assRes.assessments.length > 0 && !selectedAssessmentId) {
        setSelectedAssessmentId(assRes.assessments[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load academic records.');
    }
  }

  useEffect(() => {
    loadGradebook();
  }, []);

  useEffect(() => {
    if (!selectedAssessmentId) return;
    const ass = assessments.find((a) => a.id === selectedAssessmentId);
    if (!ass) return;
    const classStudents = students.filter((s) => s.class_id === ass.class_id);
    const next: Record<number, { obtained: number; remarks: string }> = {};
    for (const st of classStudents) {
      const existing = marks.find((m) => m.assessment_id === ass.id && m.student_id === st.id);
      next[st.id] = {
        obtained: existing ? existing.marks_obtained : 0,
        remarks: existing ? existing.teacher_remarks : '',
      };
    }
    setMarksDraft(next);
  }, [selectedAssessmentId, assessments, students, marks]);

  async function handleCreateAssessment(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ id: number; message: string }>('/api/academics/assessments', {
        method: 'POST',
        body: JSON.stringify({
          classId,
          subjectId,
          title,
          assessmentType,
          assessmentDate,
          maxMarks,
          isPublished: false,
        }),
      });
      setNotice(res.message);
      setShowCreate(false);
      setTitle('');
      setSelectedAssessmentId(res.id);
      await loadGradebook();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create assessment.');
    }
  }

  async function handleSaveMarks(e: FormEvent) {
    e.preventDefault();
    if (!selectedAssessmentId) return;
    const ass = assessments.find((a) => a.id === selectedAssessmentId);
    if (!ass) return;
    const classStudents = students.filter((s) => s.class_id === ass.class_id);
    setError(null);
    try {
      const entries = classStudents.map((st) => ({
        studentId: st.id,
        marksObtained: marksDraft[st.id]?.obtained ?? 0,
        teacherRemarks: marksDraft[st.id]?.remarks || '',
      }));
      const res = await apiFetch<{ message: string }>('/api/academics/marks', {
        method: 'POST',
        body: JSON.stringify({ assessmentId: selectedAssessmentId, entries }),
      });
      setNotice(res.message);
      await loadGradebook();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save marks.');
    }
  }

  async function handleTogglePublish(ass: AssessmentItem) {
    setError(null);
    try {
      const res = await apiFetch<{ message: string }>(`/api/academics/assessments/${ass.id}/publish`, {
        method: 'PATCH',
        body: JSON.stringify({ isPublished: !ass.is_published }),
      });
      setNotice(res.message);
      await loadGradebook();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not toggle publish status.');
    }
  }

  async function handleSaveRules(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/academics/grading-rules', {
        method: 'PUT',
        body: JSON.stringify({ rules }),
      });
      setNotice(res.message);
      setShowRulesEditor(false);
      await loadGradebook();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update grading rules.');
    }
  }

  const activeAssessment = assessments.find((a) => a.id === selectedAssessmentId) || null;
  const activeClassStudents = activeAssessment
    ? students.filter((s) => s.class_id === activeAssessment.class_id)
    : [];

  // Subject comparison chart data
  const subjectStats = Array.from(
    marks.reduce((acc, m) => {
      const cur = acc.get(m.subject_name) || { sum: 0, count: 0 };
      acc.set(m.subject_name, { sum: cur.sum + m.percentage, count: cur.count + 1 });
      return acc;
    }, new Map<string, { sum: number; count: number }>())
  ).map(([subject, val]) => ({
    subject,
    average: Number((val.sum / val.count).toFixed(1)),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Academic Gradebook & Report Cards</h2>
          <p className="text-sm text-slate-600">
            {canEdit
              ? 'Create quizzes, tests, and exams for assigned classes, enter marks, and publish official grades.'
              : 'Track published subject scores, class progress charts, and download official PDF report cards.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => setShowRulesEditor((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-[#172554] hover:bg-slate-50"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Grading Rules</span>
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white"
            >
              <Plus className="w-4 h-4" />
              <span>{showCreate ? 'Close' : 'New Assessment'}</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">{error}</div>}
      {notice && <div className="p-3.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-sm">{notice}</div>}

      {/* Admin Grading Rules Configurator */}
      {showRulesEditor && user.role === 'admin' && (
        <form onSubmit={handleSaveRules} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#172554]">Configurable Institutional Grading Scale</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2 px-3">Grade</th>
                  <th className="py-2 px-3">Min %</th>
                  <th className="py-2 px-3">Max %</th>
                  <th className="py-2 px-3">GPA</th>
                  <th className="py-2 px-3">Descriptor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rules.map((r, idx) => (
                  <tr key={r.id}>
                    <td className="py-2 px-3 font-bold text-[#172554]">{r.grade_label}</td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        step="0.01"
                        value={r.min_percentage}
                        onChange={(e) => {
                          const next = [...rules];
                          next[idx] = { ...r, min_percentage: Number(e.target.value) };
                          setRules(next);
                        }}
                        className="w-24 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        step="0.01"
                        value={r.max_percentage}
                        onChange={(e) => {
                          const next = [...rules];
                          next[idx] = { ...r, max_percentage: Number(e.target.value) };
                          setRules(next);
                        }}
                        className="w-24 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        step="0.1"
                        value={r.gpa_points}
                        onChange={(e) => {
                          const next = [...rules];
                          next[idx] = { ...r, gpa_points: Number(e.target.value) };
                          setRules(next);
                        }}
                        className="w-20 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        value={r.remarks}
                        onChange={(e) => {
                          const next = [...rules];
                          next[idx] = { ...r, remarks: e.target.value };
                          setRules(next);
                        }}
                        className="w-full px-2 py-1 text-xs border border-slate-300 rounded"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#172554] text-white">
              Save & Recalculate Grades
            </button>
          </div>
        </form>
      )}

      {/* Teacher Create Assessment */}
      {showCreate && canEdit && (
        <form onSubmit={handleCreateAssessment} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#172554]">Create Assessment</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Class</label>
              <select
                value={classId}
                onChange={(e) => setClassId(Number(e.target.value))}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {availableClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(Number(e.target.value))}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {meta.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Thermodynamics Quiz 2"
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Type</label>
              <select
                value={assessmentType}
                onChange={(e) => setAssessmentType(e.target.value as typeof assessmentType)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {['Quiz', 'Test', 'Assignment', 'Midterm', 'Final'].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Max Marks</label>
              <input
                type="number"
                min={1}
                value={maxMarks}
                onChange={(e) => setMaxMarks(Number(e.target.value))}
                className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex items-center justify-between">
            <input
              type="date"
              value={assessmentDate}
              onChange={(e) => setAssessmentDate(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
            <button type="submit" className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] text-white">
              Create Draft Assessment
            </button>
          </div>
        </form>
      )}

      {/* Teacher Marks Entry Workbench */}
      {canEdit && assessments.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex items-center gap-3 flex-wrap">
              <label className="text-xs font-semibold text-slate-700">Select Assessment:</label>
              <select
                value={selectedAssessmentId || ''}
                onChange={(e) => setSelectedAssessmentId(Number(e.target.value))}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {assessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({a.class_name} · {a.subject_name}) [{a.is_published ? 'Published' : 'Draft'}]
                  </option>
                ))}
              </select>
            </div>
            {activeAssessment && (
              <button
                type="button"
                onClick={() => handleTogglePublish(activeAssessment)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg ${
                  activeAssessment.is_published
                    ? 'border border-slate-300 text-slate-700 hover:bg-slate-50'
                    : 'bg-[#0D9488] text-white hover:bg-[#0F766E]'
                }`}
              >
                {activeAssessment.is_published ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{activeAssessment.is_published ? 'Unpublish' : 'Publish Results'}</span>
              </button>
            )}
          </div>

          {activeAssessment && (
            <form onSubmit={handleSaveMarks} className="space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Roll #</th>
                      <th className="py-2.5 px-4">Student</th>
                      <th className="py-2.5 px-4">Score (/{activeAssessment.max_marks})</th>
                      <th className="py-2.5 px-4">Teacher Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {activeClassStudents.map((st) => (
                      <tr key={st.id}>
                        <td className="py-2.5 px-4 font-mono text-xs text-[#172554]">{st.roll_number}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{st.full_name}</td>
                        <td className="py-2.5 px-4">
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={activeAssessment.max_marks}
                            value={marksDraft[st.id]?.obtained ?? 0}
                            onChange={(e) =>
                              setMarksDraft((prev) => ({
                                ...prev,
                                [st.id]: {
                                  obtained: Number(e.target.value),
                                  remarks: prev[st.id]?.remarks || '',
                                },
                              }))
                            }
                            className="w-24 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <input
                            type="text"
                            value={marksDraft[st.id]?.remarks || ''}
                            onChange={(e) =>
                              setMarksDraft((prev) => ({
                                ...prev,
                                [st.id]: {
                                  obtained: prev[st.id]?.obtained ?? 0,
                                  remarks: e.target.value,
                                },
                              }))
                            }
                            placeholder="Optional feedback..."
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end">
                <button type="submit" className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#172554] text-white">
                  Save Student Marks
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Performance Comparison Chart + Report Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-base font-bold text-[#172554] mb-1">Subject Averages</h3>
          <p className="text-xs text-slate-500 mb-4">Comparative performance across subjects (%)</p>
          <div className="h-60 w-full">
            {subjectStats.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">No published grades yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={subjectStats}>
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

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#0D9488]" />
              <h3 className="text-sm font-bold text-[#172554]">Published Marks & Report Cards</h3>
            </div>
            <div className="flex flex-wrap gap-2">
              {students.slice(0, 3).map((st) => {
                const stMarks = marks.filter((m) => m.student_id === st.id);
                if (stMarks.length === 0) return null;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => downloadReportCardPdf(st.full_name, st.roll_number, st.class_name, stMarks)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#172554] hover:bg-[#1E3A8A] text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PDF: {st.full_name.split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 sticky top-0">
                  <th className="py-2.5 px-4">Student</th>
                  <th className="py-2.5 px-4">Subject & Assessment</th>
                  <th className="py-2.5 px-4">Score</th>
                  <th className="py-2.5 px-4">%</th>
                  <th className="py-2.5 px-4">Grade</th>
                  <th className="py-2.5 px-4">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {marks.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No published assessment results available.
                    </td>
                  </tr>
                ) : (
                  marks.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{m.student_name}</div>
                        <div className="text-xs text-slate-500 font-mono">{m.roll_number}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{m.subject_name}</div>
                        <div className="text-xs text-slate-500">
                          {m.assessment_title} · {m.assessment_type}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs tabular-nums">
                        {m.marks_obtained}/{m.max_marks}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs font-semibold tabular-nums">
                        {m.percentage.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 font-bold text-[#0D9488]">{m.grade_label}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">{m.teacher_remarks || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
