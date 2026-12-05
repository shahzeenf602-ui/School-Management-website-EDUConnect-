import { useEffect, useState, type FormEvent } from 'react';
import { BookOpen, Calendar, Plus, Search, Trash2, Users } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { HomeworkItem, MetaData, StudentRecord, TimetableSlot, User } from '../types.ts';
import { StatusLabel } from './StatusText.tsx';

interface AcademicsDirectoryPanelProps {
  user: User;
  meta: MetaData;
  onRefreshMeta: () => void;
}

export function AcademicsDirectoryPanel({ user, meta, onRefreshMeta }: AcademicsDirectoryPanelProps) {
  const [tab, setTab] = useState<'students' | 'teachers' | 'timetable' | 'homework'>('students');
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [timetables, setTimetables] = useState<TimetableSlot[]>([]);
  const [homework, setHomework] = useState<HomeworkItem[]>([]);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Admin Student Modal
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [rollNumber, setRollNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('2012-01-15');
  const [gender, setGender] = useState('Male');
  const [classId, setClassId] = useState<number>(meta.classes[0]?.id || 1);
  const [parentUserId, setParentUserId] = useState<string>('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');

  // Teacher Assignment Form
  const [assignTeacherId, setAssignTeacherId] = useState<number>(meta.teachers[0]?.id || 1);
  const [assignClassId, setAssignClassId] = useState<number>(meta.classes[0]?.id || 1);
  const [assignSubjectId, setAssignSubjectId] = useState<number>(meta.subjects[0]?.id || 1);
  const [isClassTeacher, setIsClassTeacher] = useState(false);

  // Timetable Form
  const [ttClassId, setTtClassId] = useState<number>(meta.classes[0]?.id || 1);
  const [ttSubjectId, setTtSubjectId] = useState<number>(meta.subjects[0]?.id || 1);
  const [ttTeacherId, setTtTeacherId] = useState<number>(meta.teachers[0]?.id || 1);
  const [ttDay, setTtDay] = useState('Monday');
  const [ttStart, setTtStart] = useState('08:30');
  const [ttEnd, setTtEnd] = useState('09:20');
  const [ttRoom, setTtRoom] = useState('Room 201');

  // Homework Form
  const availableTeacherClasses =
    user.role === 'teacher' && meta.assignedClassIds
      ? meta.classes.filter((c) => meta.assignedClassIds!.includes(c.id))
      : meta.classes;
  const [hwClassId, setHwClassId] = useState<number>(availableTeacherClasses[0]?.id || meta.classes[0]?.id || 1);
  const [hwSubjectId, setHwSubjectId] = useState<number>(meta.subjects[0]?.id || 1);
  const [hwTitle, setHwTitle] = useState('');
  const [hwDesc, setHwDesc] = useState('');
  const [hwDueDate, setHwDueDate] = useState('2026-12-18');
  const [submissionTextMap, setSubmissionTextMap] = useState<Record<number, string>>({});

  async function loadAll() {
    try {
      const q = new URLSearchParams();
      if (search) q.set('search', search);
      if (classFilter) q.set('classId', classFilter);
      const [stuRes, ttRes, hwRes] = await Promise.all([
        apiFetch<{ students: StudentRecord[] }>(`/api/students?${q.toString()}`),
        apiFetch<{ timetables: TimetableSlot[] }>(`/api/timetables${classFilter ? `?classId=${classFilter}` : ''}`),
        apiFetch<{ homework: HomeworkItem[] }>('/api/homework'),
      ]);
      setStudents(stuRes.students);
      setTimetables(ttRes.timetables);
      setHomework(hwRes.homework);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load directory data.');
    }
  }

  useEffect(() => {
    loadAll();
  }, [search, classFilter]);

  async function handleCreateStudent(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const selectedClass = meta.classes.find((c) => c.id === classId);
      await apiFetch('/api/students', {
        method: 'POST',
        body: JSON.stringify({
          rollNumber,
          fullName,
          dateOfBirth,
          gender,
          classId,
          section: selectedClass?.section || 'A',
          parentUserId: parentUserId ? Number(parentUserId) : null,
          guardianName,
          guardianPhone,
          guardianEmail,
        }),
      });
      setNotice(`Student ${fullName} enrolled.`);
      setShowAddStudent(false);
      setRollNumber('');
      setFullName('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create student.');
    }
  }

  async function handleDeleteStudent(id: number, name: string) {
    setError(null);
    try {
      await apiFetch(`/api/students/${id}`, { method: 'DELETE' });
      setNotice(`Removed student record for ${name}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete student.');
    }
  }

  async function handleAssignTeacher(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/teacher-assignments', {
        method: 'POST',
        body: JSON.stringify({
          teacherUserId: assignTeacherId,
          classId: assignClassId,
          subjectId: assignSubjectId,
          isClassTeacher,
        }),
      });
      setNotice('Teacher assignment saved.');
      onRefreshMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save assignment.');
    }
  }

  async function handleAddTimetable(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/timetables', {
        method: 'POST',
        body: JSON.stringify({
          classId: ttClassId,
          subjectId: ttSubjectId,
          teacherUserId: ttTeacherId,
          dayOfWeek: ttDay,
          startTime: ttStart,
          endTime: ttEnd,
          room: ttRoom,
        }),
      });
      setNotice('Timetable period added.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add timetable slot.');
    }
  }

  async function handleCreateHomework(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/homework', {
        method: 'POST',
        body: JSON.stringify({
          classId: hwClassId,
          subjectId: hwSubjectId,
          title: hwTitle,
          description: hwDesc,
          dueDate: hwDueDate,
        }),
      });
      setNotice('Homework assignment published.');
      setHwTitle('');
      setHwDesc('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish homework.');
    }
  }

  async function handleSubmitHomework(hwId: number) {
    const text = submissionTextMap[hwId] || '';
    setError(null);
    try {
      await apiFetch(`/api/homework/${hwId}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: students[0]?.id,
          submissionText: text,
        }),
      });
      setNotice('Homework response submitted.');
      setSubmissionTextMap((prev) => ({ ...prev, [hwId]: '' }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit homework.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Students, Faculty, Timetables & Homework</h2>
          <p className="text-sm text-slate-600">
            Role-scoped rosters, teacher subject allocations, weekly class schedules, and homework tracking.
          </p>
        </div>
        <div className="inline-flex p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
          {[
            { id: 'students', label: 'Students' },
            { id: 'teachers', label: 'Faculty Allocations' },
            { id: 'timetable', label: 'Timetable' },
            { id: 'homework', label: 'Homework' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                tab === item.id ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">{error}</div>}
      {notice && <div className="p-3.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-sm">{notice}</div>}

      {/* STUDENTS TAB */}
      {tab === 'students' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search student, roll #, guardian..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">All Classes in Scope</option>
                {meta.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {user.role === 'admin' && (
              <button
                type="button"
                onClick={() => setShowAddStudent((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#172554] hover:bg-[#1E3A8A] text-white whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{showAddStudent ? 'Close Form' : 'Enroll Student'}</span>
              </button>
            )}
          </div>

          {showAddStudent && user.role === 'admin' && (
            <form onSubmit={handleCreateStudent} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-base font-bold text-[#172554]">Enroll New Student</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Roll Number *</label>
                  <input
                    required
                    value={rollNumber}
                    onChange={(e) => setRollNumber(e.target.value)}
                    placeholder="EC-9A-09"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Student Full Name *</label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth *</label>
                  <input
                    type="date"
                    required
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Class *</label>
                  <select
                    value={classId}
                    onChange={(e) => setClassId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {meta.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Gender *</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Link Parent Account</label>
                  <select
                    value={parentUserId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setParentUserId(val);
                      const found = meta.parents.find((p) => String(p.id) === val);
                      if (found) {
                        setGuardianName(found.full_name);
                        setGuardianPhone(found.phone);
                        setGuardianEmail(found.email);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Manual Guardian Entry</option>
                    {meta.parents.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} ({p.email})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Guardian Name *</label>
                  <input
                    required
                    value={guardianName}
                    onChange={(e) => setGuardianName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Guardian Phone *</label>
                  <input
                    required
                    value={guardianPhone}
                    onChange={(e) => setGuardianPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Guardian Email *</label>
                  <input
                    type="email"
                    required
                    value={guardianEmail}
                    onChange={(e) => setGuardianEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white"
                >
                  Save Student Profile
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Roll #</th>
                    <th className="py-3 px-4">Student Name</th>
                    <th className="py-3 px-4">Class & Section</th>
                    <th className="py-3 px-4">Guardian</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">Status</th>
                    {user.role === 'admin' && <th className="py-3 px-4 text-right">Manage</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {students.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No students found in your access scope.
                      </td>
                    </tr>
                  ) : (
                    students.map((st) => (
                      <tr key={st.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-[#172554]">{st.roll_number}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{st.full_name}</div>
                          <div className="text-xs text-slate-500">
                            {st.gender} · DOB {st.date_of_birth}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">{st.class_name}</td>
                        <td className="py-3 px-4 text-slate-700">{st.guardian_name}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <div>{st.guardian_phone}</div>
                          <div>{st.guardian_email}</div>
                        </td>
                        <td className="py-3 px-4">
                          <StatusLabel status={st.status} />
                        </td>
                        {user.role === 'admin' && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteStudent(st.id, st.full_name)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md"
                              title="Delete student"
                            >
                              <Trash2 className="w-4 h-4" />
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
        </div>
      )}

      {/* TEACHER ALLOCATIONS TAB */}
      {tab === 'teachers' && (
        <div className="space-y-6">
          {user.role === 'admin' && (
            <form onSubmit={handleAssignTeacher} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-base font-bold text-[#172554]">Allocate Teacher to Class & Subject</h3>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Teacher</label>
                  <select
                    value={assignTeacherId}
                    onChange={(e) => setAssignTeacherId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {meta.teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Class</label>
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
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
                  <select
                    value={assignSubjectId}
                    onChange={(e) => setAssignSubjectId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {meta.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={isClassTeacher}
                      onChange={(e) => setIsClassTeacher(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Class Advisor</span>
                  </label>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white whitespace-nowrap"
                  >
                    Assign
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center gap-2">
              <Users className="w-4 h-4 text-[#172554]" />
              <h3 className="text-sm font-bold text-[#172554]">Subject & Class Teacher Allocations</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Teacher</th>
                    <th className="py-3 px-4">Class</th>
                    <th className="py-3 px-4">Subject</th>
                    <th className="py-3 px-4">Role</th>
                    {user.role === 'admin' && <th className="py-3 px-4 text-right">Remove</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {meta.teacherAssignments.map((ta) => (
                    <tr key={ta.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">{ta.teacher_name}</td>
                      <td className="py-3 px-4 text-slate-700">{ta.class_name}</td>
                      <td className="py-3 px-4 text-slate-700">
                        <span className="font-mono text-xs text-slate-500 mr-2">{ta.subject_code}</span>
                        {ta.subject_name}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {ta.is_class_teacher ? 'Class Advisor & Instructor' : 'Subject Instructor'}
                      </td>
                      {user.role === 'admin' && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/teacher-assignments/${ta.id}`, { method: 'DELETE' });
                              onRefreshMeta();
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TIMETABLE TAB */}
      {tab === 'timetable' && (
        <div className="space-y-6">
          {user.role === 'admin' && (
            <form onSubmit={handleAddTimetable} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-base font-bold text-[#172554]">Add Weekly Timetable Period</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-7 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Class</label>
                  <select
                    value={ttClassId}
                    onChange={(e) => setTtClassId(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {meta.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
                  <select
                    value={ttSubjectId}
                    onChange={(e) => setTtSubjectId(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {meta.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Teacher</label>
                  <select
                    value={ttTeacherId}
                    onChange={(e) => setTtTeacherId(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {meta.teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Day</label>
                  <select
                    value={ttDay}
                    onChange={(e) => setTtDay(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Time</label>
                  <div className="flex gap-1">
                    <input
                      type="time"
                      value={ttStart}
                      onChange={(e) => setTtStart(e.target.value)}
                      className="w-full px-1.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="time"
                      value={ttEnd}
                      onChange={(e) => setTtEnd(e.target.value)}
                      className="w-full px-1.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Room</label>
                  <input
                    value={ttRoom}
                    onChange={(e) => setTtRoom(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#172554] hover:bg-[#1E3A8A] text-white"
                >
                  Add Slot
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#0D9488]" />
              <h3 className="text-sm font-bold text-[#172554]">Weekly Class Schedule</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Day</th>
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Class</th>
                    <th className="py-3 px-4">Subject</th>
                    <th className="py-3 px-4">Instructor</th>
                    <th className="py-3 px-4">Room</th>
                    {user.role === 'admin' && <th className="py-3 px-4 text-right">Remove</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {timetables.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No timetable slots scheduled.
                      </td>
                    </tr>
                  ) : (
                    timetables.map((slot) => (
                      <tr key={slot.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-semibold text-[#172554]">{slot.day_of_week}</td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums">
                          {slot.start_time} – {slot.end_time}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{slot.class_name}</td>
                        <td className="py-3 px-4 text-slate-900 font-medium">{slot.subject_name}</td>
                        <td className="py-3 px-4 text-slate-700">{slot.teacher_name}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">{slot.room || '—'}</td>
                        {user.role === 'admin' && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/timetables/${slot.id}`, { method: 'DELETE' });
                                await loadAll();
                              }}
                              className="p-1.5 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-4 h-4" />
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
        </div>
      )}

      {/* HOMEWORK TAB */}
      {tab === 'homework' && (
        <div className="space-y-6">
          {(user.role === 'teacher' || user.role === 'admin') && (
            <form onSubmit={handleCreateHomework} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-base font-bold text-[#172554]">Post Homework Assignment</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Class</label>
                  <select
                    value={hwClassId}
                    onChange={(e) => setHwClassId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {availableTeacherClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
                  <select
                    value={hwSubjectId}
                    onChange={(e) => setHwSubjectId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {meta.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    required
                    value={hwDueDate}
                    onChange={(e) => setHwDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Assignment Title</label>
                <input
                  required
                  value={hwTitle}
                  onChange={(e) => setHwTitle(e.target.value)}
                  placeholder="Chapter 6 Practice Exercises"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Instructions</label>
                <textarea
                  rows={2}
                  required
                  value={hwDesc}
                  onChange={(e) => setHwDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white"
                >
                  Publish Homework
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-4">
            {homework.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                No homework assignments posted yet.
              </div>
            ) : (
              homework.map((hw) => (
                <div key={hw.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="text-xs text-slate-500 mb-0.5">
                        {hw.class_name} · {hw.subject_name} · Assigned by {hw.teacher_name}
                      </div>
                      <h4 className="text-base font-bold text-[#172554] flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-[#0D9488]" />
                        <span>{hw.title}</span>
                      </h4>
                    </div>
                    <div className="text-xs font-mono font-semibold text-slate-700">Due {hw.due_date}</div>
                  </div>
                  <p className="text-sm text-slate-700">{hw.description}</p>

                  {hw.submissions.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 space-y-1">
                      <div className="font-semibold text-slate-700">Submissions ({hw.submissions.length}):</div>
                      {hw.submissions.map((sub) => (
                        <div key={sub.id} className="flex items-center justify-between gap-2 py-1">
                          <span>
                            <span className="font-semibold">{sub.student_name}:</span> {sub.submission_text}
                          </span>
                          <StatusLabel status={sub.status} />
                        </div>
                      ))}
                    </div>
                  )}

                  {(user.role === 'student' || user.role === 'parent') && students.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={submissionTextMap[hw.id] || ''}
                        onChange={(e) => setSubmissionTextMap((prev) => ({ ...prev, [hw.id]: e.target.value }))}
                        placeholder="Enter completion note or summary..."
                        className="flex-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => handleSubmitHomework(hw.id)}
                        className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#172554] hover:bg-[#1E3A8A] text-white whitespace-nowrap"
                      >
                        Mark Submitted
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
