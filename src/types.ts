export type UserRole = 'parent' | 'student' | 'teacher' | 'admin' | 'accountant';

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  phone: string;
  address: string;
}

export interface ClassItem {
  id: number;
  name: string;
  grade_level: string;
  section: string;
  room_number: string;
  academic_year: string;
}

export interface SubjectItem {
  id: number;
  code: string;
  name: string;
  department: string;
  max_marks: number;
}

export interface TeacherOption {
  id: number;
  full_name: string;
  email: string;
  phone: string;
}

export interface ParentOption {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  address: string;
}

export interface TeacherAssignment {
  id: number;
  teacher_user_id: number;
  class_id: number;
  subject_id: number;
  is_class_teacher: number;
  teacher_name: string;
  class_name: string;
  subject_name: string;
  subject_code: string;
}

export interface MetaData {
  classes: ClassItem[];
  subjects: SubjectItem[];
  teachers: TeacherOption[];
  parents: ParentOption[];
  teacherAssignments: TeacherAssignment[];
  assignedClassIds: number[] | null;
}

export interface StudentRecord {
  id: number;
  user_id: number | null;
  roll_number: string;
  full_name: string;
  date_of_birth: string;
  gender: string;
  class_id: number;
  class_name: string;
  grade_level: string;
  section: string;
  parent_user_id: number | null;
  guardian_name: string;
  guardian_phone: string;
  guardian_email: string;
  address: string;
  admission_date: string;
  status: string;
}

export interface AdmissionDocument {
  id: number;
  doc_type: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  uploaded_at: string;
}

export interface AdmissionRecord {
  id: number;
  application_number: string;
  parent_user_id: number | null;
  parent_name: string;
  parent_email: string;
  parent_phone: string;
  parent_phone_verified: number;
  address: string;
  child_name: string;
  child_dob: string;
  child_gender: string;
  applying_grade: string;
  previous_school: string;
  medical_notes: string;
  status: 'Pending Review' | 'Under Verification' | 'Approved' | 'Rejected';
  admin_remarks: string;
  created_at: string;
  documents: AdmissionDocument[];
}

export interface TimetableSlot {
  id: number;
  class_id: number;
  class_name: string;
  subject_id: number;
  subject_name: string;
  subject_code: string;
  teacher_user_id: number;
  teacher_name: string;
  day_of_week: string;
  start_time: string;
  end_time: string;
  room: string;
}

export interface HomeworkItem {
  id: number;
  class_id: number;
  class_name: string;
  subject_id: number;
  subject_name: string;
  teacher_name: string;
  title: string;
  description: string;
  due_date: string;
  attachment_name: string | null;
  submissions: Array<{
    id: number;
    student_id: number;
    student_name: string;
    submission_text: string;
    submitted_at: string;
    status: string;
  }>;
}

export interface AttendanceRecord {
  id: number;
  student_id: number;
  student_name: string;
  roll_number: string;
  class_id: number;
  class_name: string;
  attendance_date: string;
  status: 'Present' | 'Absent' | 'Late' | 'Excused';
  remarks: string;
  marked_by_name: string;
  updated_at: string;
}

export interface AttendanceAuditLog {
  id: number;
  student_id: number;
  student_name: string;
  roll_number: string;
  attendance_date: string;
  previous_status: string | null;
  new_status: string;
  changed_by_name: string;
  change_reason: string;
  changed_at: string;
}

export interface FeeSubmission {
  id: number;
  challan_id: number;
  submitted_by_name: string;
  payment_channel: string;
  transaction_ref: string;
  paid_amount: number;
  receipt_file_name: string;
  submission_notes: string;
  status: 'Under Review' | 'Verified' | 'Rejected';
  verified_by_name: string | null;
  verified_at: string | null;
  rejection_reason: string;
  submitted_at: string;
}

export interface FeeChallan {
  id: number;
  challan_number: string;
  student_id: number;
  student_name: string;
  roll_number: string;
  class_name: string;
  guardian_name: string;
  guardian_email: string;
  guardian_phone: string;
  billing_month: string;
  due_date: string;
  tuition_fee: number;
  lab_fee: number;
  transport_fee: number;
  discount_amount: number;
  late_fee: number;
  total_amount: number;
  status: 'Pending' | 'Under Review' | 'Paid' | 'Overdue' | 'Rejected';
  notes: string;
  created_at: string;
  submissions: FeeSubmission[];
}

export interface GradingRule {
  id: number;
  grade_label: string;
  min_percentage: number;
  max_percentage: number;
  gpa_points: number;
  remarks: string;
  sort_order: number;
}

export interface AssessmentItem {
  id: number;
  class_id: number;
  class_name: string;
  subject_id: number;
  subject_name: string;
  subject_code: string;
  teacher_name: string;
  title: string;
  assessment_type: 'Quiz' | 'Test' | 'Assignment' | 'Midterm' | 'Final';
  assessment_date: string;
  max_marks: number;
  is_published: number;
}

export interface AssessmentMark {
  id: number;
  assessment_id: number;
  student_id: number;
  student_name: string;
  roll_number: string;
  assessment_title: string;
  assessment_type: string;
  max_marks: number;
  assessment_date: string;
  is_published: number;
  class_id: number;
  class_name: string;
  subject_name: string;
  marks_obtained: number;
  percentage: number;
  grade_label: string;
  teacher_remarks: string;
}

export interface AnnouncementItem {
  id: number;
  title: string;
  body: string;
  scope: 'school' | 'class';
  target_class_id: number | null;
  target_class_name: string | null;
  priority: 'High' | 'Normal' | 'Low';
  attachment_name: string | null;
  author_name: string;
  author_role: string;
  published_at: string;
  is_read: number;
}

export interface IntegrationEvent {
  id: number;
  event_id: string;
  event_key: string;
  event_type: string;
  recipient_role: string;
  recipient_name: string;
  recipient_email: string;
  recipient_phone: string;
  channel: string;
  payload_json: string;
  whatsapp_template: string;
  delivery_status: 'queued' | 'delivered' | 'failed' | 'not_configured';
  attempts: number;
  last_http_status: number | null;
  last_error: string | null;
  created_at: string;
  delivered_at: string | null;
}

export interface DashboardData {
  totalStudents: number;
  attendanceSummary: {
    total: number;
    present: number;
    absent: number;
    late: number;
    excused: number;
  };
  attendanceTrend: Array<{ date: string; present: number; absent: number; late: number }>;
  feeSummary: {
    paid_amount: number;
    outstanding_amount: number;
    under_review_amount: number;
    pending_verifications: number;
    overdue_count: number;
  } | null;
  feeByMonth: Array<{ month: string; collected: number; pending: number }>;
  academicSummary: { avg_pct: number | null; graded_count: number };
  subjectBreakdown: Array<{ subject: string; average: number }>;
  pendingAdmissions: number;
  unreadAnnouncements: number;
}
