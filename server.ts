import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  type AuthenticatedRequest,
  type AuthUser,
  type UserRole,
  createAuthMiddleware,
  hashPassword,
  requireRoles,
  signAuthToken,
  validatePasswordStrength,
  verifyPassword,
} from './server/auth.ts';
import { getDb } from './server/db.ts';
import { dispatchIntegrationEvent, getIntegrationStatusSummary } from './server/integrations.ts';
import { resolveSafeUploadPath, saveValidatedUpload } from './server/uploads.ts';

const PORT = 3000;
const db = getDb();

const app = express();
app.use(express.json({ limit: '12mb' }));

function getUserById(id: number): AuthUser | undefined {
  const row = db
    .prepare(
      `SELECT id, email, full_name, role, phone, address FROM users WHERE id = ? AND is_active = 1`
    )
    .get(id) as AuthUser | undefined;
  return row;
}

const requireAuth = createAuthMiddleware(getUserById);

function getTeacherAssignedClassIds(teacherUserId: number): number[] {
  const rows = db
    .prepare(`SELECT DISTINCT class_id FROM teacher_assignments WHERE teacher_user_id = ?`)
    .all(teacherUserId) as { class_id: number }[];
  return rows.map((r) => r.class_id);
}

function teacherHasClassSubject(teacherUserId: number, classId: number, subjectId?: number): boolean {
  if (subjectId !== undefined) {
    const row = db
      .prepare(
        `SELECT 1 as ok FROM teacher_assignments WHERE teacher_user_id = ? AND class_id = ? AND subject_id = ?`
      )
      .get(teacherUserId, classId, subjectId);
    return Boolean(row);
  }
  const row = db
    .prepare(`SELECT 1 as ok FROM teacher_assignments WHERE teacher_user_id = ? AND class_id = ?`)
    .get(teacherUserId, classId);
  return Boolean(row);
}

function getScopedStudentIds(user: AuthUser): number[] | null {
  if (user.role === 'admin' || user.role === 'accountant') return null; // unrestricted
  if (user.role === 'parent') {
    const rows = db
      .prepare(`SELECT id FROM students WHERE parent_user_id = ?`)
      .all(user.id) as { id: number }[];
    return rows.map((r) => r.id);
  }
  if (user.role === 'student') {
    const rows = db
      .prepare(`SELECT id FROM students WHERE user_id = ?`)
      .all(user.id) as { id: number }[];
    return rows.map((r) => r.id);
  }
  if (user.role === 'teacher') {
    const classIds = getTeacherAssignedClassIds(user.id);
    if (classIds.length === 0) return [];
    const placeholders = classIds.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT id FROM students WHERE class_id IN (${placeholders})`)
      .all(...classIds) as { id: number }[];
    return rows.map((r) => r.id);
  }
  return [];
}

function canAccessStudent(user: AuthUser, studentId: number): boolean {
  const scoped = getScopedStudentIds(user);
  if (scoped === null) return true;
  return scoped.includes(studentId);
}

function calculateGradeFromRules(percentage: number): string {
  const rules = db
    .prepare(`SELECT grade_label, min_percentage, max_percentage FROM grading_rules ORDER BY sort_order ASC`)
    .all() as { grade_label: string; min_percentage: number; max_percentage: number }[];
  for (const r of rules) {
    if (percentage >= r.min_percentage && percentage <= r.max_percentage + 0.01) {
      return r.grade_label;
    }
  }
  return percentage >= 90 ? 'A+' : 'F';
}

// ==========================================
// AUTHENTICATION & ACCOUNT ROUTES
// ==========================================

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body ?? {};
  if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Email and password are required.' });
  }
  const normalizedEmail = email.trim().toLowerCase();
  const row = db
    .prepare(
      `SELECT id, email, password_hash, full_name, role, phone, address, is_active FROM users WHERE LOWER(email) = ?`
    )
    .get(normalizedEmail) as
    | (AuthUser & { password_hash: string; is_active: number })
    | undefined;

  if (!row || !row.is_active || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const token = signAuthToken(row.id, row.role);
  const user: AuthUser = {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    role: row.role,
    phone: row.phone,
    address: row.address,
  };
  return res.json({ token, user });
});

app.post('/api/auth/register', async (req, res) => {
  const { email, password, fullName, role, phone, address } = req.body ?? {};
  const allowedSelfRoles: UserRole[] = ['parent', 'student'];
  const targetRole: UserRole = allowedSelfRoles.includes(role) ? role : 'parent';

  if (!email || !fullName || !password || typeof email !== 'string' || typeof fullName !== 'string') {
    return res.status(400).json({ error: 'Full name, email, and password are required.' });
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const cleanEmail = email.trim().toLowerCase();
  if (!emailRegex.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (fullName.trim().length < 2) {
    return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
  }

  const strength = validatePasswordStrength(password);
  if (!strength.valid) {
    return res.status(400).json({ error: strength.errors.join(' ') });
  }

  const existing = db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(cleanEmail);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
  const cleanAddress = typeof address === 'string' ? address.trim() : '';

  const result = db
    .prepare(
      `INSERT INTO users (email, password_hash, full_name, role, phone, address) VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(cleanEmail, hashPassword(password), fullName.trim(), targetRole, cleanPhone, cleanAddress);

  const userId = Number(result.lastInsertRowid);
  const user = getUserById(userId)!;
  const token = signAuthToken(user.id, user.role);

  if (targetRole === 'parent') {
    await dispatchIntegrationEvent(db, {
      eventKey: `parent_registered:${user.id}`,
      eventType: 'parent_registered',
      recipientRole: 'parent',
      recipientName: user.full_name,
      recipientEmail: user.email,
      recipientPhone: user.phone,
      whatsappTemplate: 'educonnect_parent_welcome',
      whatsappParams: [user.full_name, 'EduConnect Academy'],
      emailSubject: 'Welcome to EduConnect Parent Portal',
      emailBody: `Dear ${user.full_name}, your EduConnect Parent Portal account is now active.`,
      metadata: { user_id: user.id },
    });
  }

  return res.status(201).json({ token, user });
});

app.post('/api/auth/request-reset', (req, res) => {
  const { email } = req.body ?? {};
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'Email is required.' });
  }
  const cleanEmail = email.trim().toLowerCase();
  const user = db
    .prepare(`SELECT id, full_name FROM users WHERE LOWER(email) = ? AND is_active = 1`)
    .get(cleanEmail) as { id: number; full_name: string } | undefined;

  if (!user) {
    return res.json({
      message: 'If an account matches that email, a password reset verification code has been issued.',
    });
  }

  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = crypto.createHash('sha256').update(code).digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  db.prepare(`UPDATE users SET reset_token_hash = ?, reset_expires_at = ? WHERE id = ?`).run(
    codeHash,
    expiresAt,
    user.id
  );

  // In local preview without SMTP configured, return preview notice clearly labeled
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
  return res.json({
    message: smtpConfigured
      ? 'A 6-digit password reset verification code has been sent to your registered email.'
      : 'Reset code generated in local verification mode (SMTP not configured).',
    localVerificationCode: smtpConfigured ? undefined : code,
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const { email, code, newPassword } = req.body ?? {};
  if (!email || !code || !newPassword) {
    return res.status(400).json({ error: 'Email, verification code, and new password are required.' });
  }
  const strength = validatePasswordStrength(newPassword);
  if (!strength.valid) {
    return res.status(400).json({ error: strength.errors.join(' ') });
  }
  const cleanEmail = String(email).trim().toLowerCase();
  const row = db
    .prepare(`SELECT id, reset_token_hash, reset_expires_at FROM users WHERE LOWER(email) = ?`)
    .get(cleanEmail) as
    | { id: number; reset_token_hash: string | null; reset_expires_at: string | null }
    | undefined;

  if (!row || !row.reset_token_hash || !row.reset_expires_at) {
    return res.status(400).json({ error: 'Invalid or expired reset code.' });
  }
  if (new Date(row.reset_expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: 'Reset code has expired. Please request a new one.' });
  }
  const providedHash = crypto.createHash('sha256').update(String(code).trim()).digest('hex');
  if (providedHash !== row.reset_token_hash) {
    return res.status(400).json({ error: 'Incorrect verification code.' });
  }

  db.prepare(
    `UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_expires_at = NULL WHERE id = ?`
  ).run(hashPassword(newPassword), row.id);

  return res.json({ message: 'Password updated successfully. You may now sign in.' });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  return res.json({ user: req.user });
});

app.put('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const { fullName, phone, address } = req.body ?? {};
  if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
    return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
  }
  db.prepare(`UPDATE users SET full_name = ?, phone = ?, address = ? WHERE id = ?`).run(
    fullName.trim(),
    typeof phone === 'string' ? phone.trim() : '',
    typeof address === 'string' ? address.trim() : '',
    req.user!.id
  );
  return res.json({ user: getUserById(req.user!.id) });
});

// ==========================================
// DASHBOARD & METADATA ROUTES
// ==========================================

app.get('/api/meta', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const classes = db.prepare(`SELECT * FROM classes ORDER BY grade_level, section`).all();
  const subjects = db.prepare(`SELECT * FROM subjects ORDER BY code`).all();
  const teachers = db
    .prepare(`SELECT id, full_name, email, phone FROM users WHERE role = 'teacher' AND is_active = 1 ORDER BY full_name`)
    .all();
  const parents =
    user.role === 'admin' || user.role === 'accountant'
      ? db
          .prepare(`SELECT id, full_name, email, phone, address FROM users WHERE role = 'parent' AND is_active = 1 ORDER BY full_name`)
          .all()
      : [];
  const teacherAssignments = db
    .prepare(
      `SELECT ta.*, u.full_name as teacher_name, c.name as class_name, s.name as subject_name, s.code as subject_code
       FROM teacher_assignments ta
       JOIN users u ON u.id = ta.teacher_user_id
       JOIN classes c ON c.id = ta.class_id
       JOIN subjects s ON s.id = ta.subject_id
       ORDER BY c.name, s.name`
    )
    .all();

  return res.json({
    classes,
    subjects,
    teachers,
    parents,
    teacherAssignments,
    assignedClassIds: user.role === 'teacher' ? getTeacherAssignedClassIds(user.id) : null,
  });
});

app.get('/api/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const scopedIds = getScopedStudentIds(user);

  const studentClause =
    scopedIds === null
      ? '1=1'
      : scopedIds.length === 0
      ? '1=0'
      : `student_id IN (${scopedIds.map(() => '?').join(',')})`;
  const studentArgs = scopedIds === null ? [] : scopedIds;

  const totalStudents =
    scopedIds === null
      ? (db.prepare(`SELECT COUNT(*) as cnt FROM students WHERE status = 'Active'`).get() as { cnt: number }).cnt
      : scopedIds.length;

  const attSummary = db
    .prepare(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) as present,
         SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) as absent,
         SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END) as late,
         SUM(CASE WHEN status = 'Excused' THEN 1 ELSE 0 END) as excused
       FROM attendance WHERE ${studentClause}`
    )
    .get(...studentArgs) as Record<string, number>;

  const attTrend = db
    .prepare(
      `SELECT attendance_date as date,
              SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) as present,
              SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) as absent,
              SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END) as late
       FROM attendance
       WHERE ${studentClause}
       GROUP BY attendance_date
       ORDER BY attendance_date ASC
       LIMIT 14`
    )
    .all(...studentArgs);

  const feeSummary = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'Paid' THEN total_amount ELSE 0 END), 0) as paid_amount,
         COALESCE(SUM(CASE WHEN status IN ('Pending', 'Overdue', 'Rejected') THEN total_amount ELSE 0 END), 0) as outstanding_amount,
         COALESCE(SUM(CASE WHEN status = 'Under Review' THEN total_amount ELSE 0 END), 0) as under_review_amount,
         SUM(CASE WHEN status = 'Under Review' THEN 1 ELSE 0 END) as pending_verifications,
         SUM(CASE WHEN status = 'Overdue' THEN 1 ELSE 0 END) as overdue_count
       FROM fee_challans WHERE ${studentClause}`
    )
    .get(...studentArgs) as Record<string, number>;

  const feeByMonth = db
    .prepare(
      `SELECT billing_month as month,
              SUM(CASE WHEN status = 'Paid' THEN total_amount ELSE 0 END) as collected,
              SUM(CASE WHEN status != 'Paid' THEN total_amount ELSE 0 END) as pending
       FROM fee_challans
       WHERE ${studentClause}
       GROUP BY billing_month`
    )
    .all(...studentArgs);

  const avgPerformance = db
    .prepare(
      `SELECT ROUND(AVG(am.percentage), 1) as avg_pct, COUNT(*) as graded_count
       FROM assessment_marks am
       JOIN assessments a ON a.id = am.assessment_id
       WHERE ${
         scopedIds === null
           ? '1=1'
           : scopedIds.length === 0
           ? '1=0'
           : `am.student_id IN (${scopedIds.map(() => '?').join(',')})`
       } ${user.role === 'parent' || user.role === 'student' ? 'AND a.is_published = 1' : ''}`
    )
    .get(...studentArgs) as { avg_pct: number | null; graded_count: number };

  const subjectBreakdown = db
    .prepare(
      `SELECT s.name as subject, ROUND(AVG(am.percentage), 1) as average
       FROM assessment_marks am
       JOIN assessments a ON a.id = am.assessment_id
       JOIN subjects s ON s.id = a.subject_id
       WHERE ${
         scopedIds === null
           ? '1=1'
           : scopedIds.length === 0
           ? '1=0'
           : `am.student_id IN (${scopedIds.map(() => '?').join(',')})`
       } ${user.role === 'parent' || user.role === 'student' ? 'AND a.is_published = 1' : ''}
       GROUP BY s.id, s.name`
    )
    .all(...studentArgs);

  const pendingAdmissions =
    user.role === 'admin'
      ? (db.prepare(`SELECT COUNT(*) as cnt FROM admissions WHERE status IN ('Pending Review', 'Under Verification')`).get() as { cnt: number }).cnt
      : user.role === 'parent'
      ? (db.prepare(`SELECT COUNT(*) as cnt FROM admissions WHERE parent_user_id = ?`).get(user.id) as { cnt: number }).cnt
      : 0;

  const unreadAnnouncements = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM announcements a
       WHERE NOT EXISTS (SELECT 1 FROM announcement_reads ar WHERE ar.announcement_id = a.id AND ar.user_id = ?)
         AND (a.scope = 'school' OR a.target_class_id IN (
           SELECT DISTINCT class_id FROM students WHERE ${
             scopedIds === null
               ? '1=1'
               : scopedIds.length === 0
               ? '1=0'
               : `id IN (${scopedIds.map(() => '?').join(',')})`
           }
         ))`
    )
    .get(user.id, ...studentArgs) as { cnt: number };

  return res.json({
    totalStudents,
    attendanceSummary: attSummary,
    attendanceTrend: attTrend,
    feeSummary: user.role === 'teacher' ? null : feeSummary,
    feeByMonth: user.role === 'teacher' ? [] : feeByMonth,
    academicSummary: avgPerformance,
    subjectBreakdown,
    pendingAdmissions,
    unreadAnnouncements: unreadAnnouncements.cnt,
  });
});

// ==========================================
// ADMISSIONS & PARENT PORTAL ROUTES
// ==========================================

app.get('/api/admissions', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  if (user.role !== 'admin' && user.role !== 'parent') {
    return res.status(403).json({ error: 'Only Parents and Admins can access admissions.' });
  }
  const rows =
    user.role === 'admin'
      ? db.prepare(`SELECT * FROM admissions ORDER BY created_at DESC`).all()
      : db.prepare(`SELECT * FROM admissions WHERE parent_user_id = ? ORDER BY created_at DESC`).all(user.id);

  const docsStmt = db.prepare(`SELECT id, doc_type, file_name, mime_type, file_size, uploaded_at FROM admission_documents WHERE admission_id = ?`);
  const enriched = (rows as Record<string, unknown>[]).map((r) => ({
    ...r,
    documents: docsStmt.all(r.id as number),
  }));
  return res.json({ admissions: enriched });
});

app.post('/api/admissions', requireAuth, requireRoles('parent', 'admin'), async (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const {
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
    documents,
  } = req.body ?? {};

  if (!parentName || !parentEmail || !parentPhone || !address || !childName || !childDob || !childGender || !applyingGrade) {
    return res.status(400).json({ error: 'Please complete all required parent and child admission fields.' });
  }
  if (!phoneVerified) {
    return res.status(400).json({ error: 'Please verify your contact number before submitting.' });
  }

  const appNumber = `ADM-2026-${crypto.randomInt(1100, 9999)}`;
  const insertRes = db
    .prepare(
      `INSERT INTO admissions (
        application_number, parent_user_id, parent_name, parent_email, parent_phone,
        parent_phone_verified, address, child_name, child_dob, child_gender,
        applying_grade, previous_school, medical_notes, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Review')`
    )
    .run(
      appNumber,
      user.role === 'parent' ? user.id : null,
      String(parentName).trim(),
      String(parentEmail).trim().toLowerCase(),
      String(parentPhone).trim(),
      1,
      String(address).trim(),
      String(childName).trim(),
      String(childDob).trim(),
      String(childGender).trim(),
      String(applyingGrade).trim(),
      String(previousSchool || '').trim(),
      String(medicalNotes || '').trim()
    );

  const admissionId = Number(insertRes.lastInsertRowid);

  if (Array.isArray(documents)) {
    const docStmt = db.prepare(
      `INSERT INTO admission_documents (admission_id, doc_type, file_name, mime_type, file_size, storage_path) VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const doc of documents) {
      if (doc && doc.base64Data && doc.mimeType && doc.fileName) {
        try {
          const saved = saveValidatedUpload('admissions', {
            fileName: doc.fileName,
            mimeType: doc.mimeType,
            base64Data: doc.base64Data,
          });
          docStmt.run(
            admissionId,
            String(doc.docType || 'Supporting Document'),
            saved.safeOriginalName,
            saved.mimeType,
            saved.sizeBytes,
            saved.relativePath
          );
        } catch (err) {
          db.prepare(`DELETE FROM admissions WHERE id = ?`).run(admissionId);
          return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid document upload.' });
        }
      }
    }
  }

  const webhookResult = await dispatchIntegrationEvent(db, {
    eventKey: `admission_submitted:${appNumber}`,
    eventType: 'admission_submitted',
    recipientRole: 'parent',
    recipientName: String(parentName).trim(),
    recipientEmail: String(parentEmail).trim(),
    recipientPhone: String(parentPhone).trim(),
    whatsappTemplate: 'educonnect_admission_received',
    whatsappParams: [String(parentName).trim(), String(childName).trim(), appNumber],
    emailSubject: `Admission Application Received — ${appNumber}`,
    emailBody: `Dear ${parentName}, we have received the admission application (${appNumber}) for ${childName} (${applyingGrade}).`,
    metadata: { application_number: appNumber, admission_id: admissionId, applying_grade: applyingGrade },
  });

  return res.status(201).json({
    admissionId,
    applicationNumber: appNumber,
    webhook: webhookResult,
  });
});

app.post('/api/admissions/:id/review', requireAuth, requireRoles('admin'), async (req: AuthenticatedRequest, res) => {
  const admissionId = Number(req.params.id);
  const { status, adminRemarks, assignClassId } = req.body ?? {};
  const validStatuses = ['Under Verification', 'Approved', 'Rejected'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid review status.' });
  }

  const admission = db.prepare(`SELECT * FROM admissions WHERE id = ?`).get(admissionId) as Record<string, unknown> | undefined;
  if (!admission) {
    return res.status(404).json({ error: 'Admission application not found.' });
  }

  db.prepare(
    `UPDATE admissions SET status = ?, admin_remarks = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?`
  ).run(status, String(adminRemarks || '').trim(), req.user!.id, admissionId);

  let enrolledStudentId: number | null = null;
  if (status === 'Approved') {
    let classRow = assignClassId
      ? (db.prepare(`SELECT id, section FROM classes WHERE id = ?`).get(Number(assignClassId)) as { id: number; section: string } | undefined)
      : (db.prepare(`SELECT id, section FROM classes WHERE grade_level = ? LIMIT 1`).get(admission.applying_grade as string) as { id: number; section: string } | undefined);

    if (!classRow) {
      classRow = db.prepare(`SELECT id, section FROM classes LIMIT 1`).get() as { id: number; section: string } | undefined;
    }

    if (classRow) {
      const roll = `EC-${new Date().getFullYear().toString().slice(-2)}-${crypto.randomInt(100, 999)}`;
      const existingCheck = db
        .prepare(`SELECT id FROM students WHERE full_name = ? AND guardian_email = ?`)
        .get(admission.child_name as string, admission.parent_email as string);
      if (!existingCheck) {
        const stuRes = db
          .prepare(
            `INSERT INTO students (
              roll_number, full_name, date_of_birth, gender, class_id, section,
              parent_user_id, guardian_name, guardian_phone, guardian_email, address, admission_date, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, date('now'), 'Active')`
          )
          .run(
            roll,
            admission.child_name as string,
            admission.child_dob as string,
            admission.child_gender as string,
            classRow.id,
            classRow.section,
            admission.parent_user_id as number | null,
            admission.parent_name as string,
            admission.parent_phone as string,
            admission.parent_email as string,
            admission.address as string
          );
        enrolledStudentId = Number(stuRes.lastInsertRowid);
      }
    }
  }

  const eventType = status === 'Approved' ? 'admission_approved' : status === 'Rejected' ? 'admission_rejected' : null;
  let webhookResult = null;
  if (eventType) {
    webhookResult = await dispatchIntegrationEvent(db, {
      eventKey: `${eventType}:${admission.application_number}`,
      eventType,
      recipientRole: 'parent',
      recipientName: admission.parent_name as string,
      recipientEmail: admission.parent_email as string,
      recipientPhone: admission.parent_phone as string,
      whatsappTemplate: status === 'Approved' ? 'educonnect_admission_approved' : 'educonnect_admission_update',
      whatsappParams: [
        admission.parent_name as string,
        admission.child_name as string,
        admission.application_number as string,
        status,
      ],
      emailSubject: `Admission ${status} — ${admission.application_number}`,
      emailBody: `Dear ${admission.parent_name}, your admission application (${admission.application_number}) for ${admission.child_name} is now ${status}. ${adminRemarks || ''}`,
      metadata: {
        application_number: admission.application_number,
        status,
        enrolled_student_id: enrolledStudentId,
      },
    });
  }

  return res.json({ message: `Application updated to ${status}.`, enrolledStudentId, webhook: webhookResult });
});

app.get('/api/admissions/documents/:docId', requireAuth, (req: AuthenticatedRequest, res) => {
  const docId = Number(req.params.docId);
  const doc = db
    .prepare(
      `SELECT d.*, a.parent_user_id FROM admission_documents d
       JOIN admissions a ON a.id = d.admission_id
       WHERE d.id = ?`
    )
    .get(docId) as { file_name: string; mime_type: string; storage_path: string; parent_user_id: number | null } | undefined;

  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  if (req.user!.role !== 'admin' && req.user!.id !== doc.parent_user_id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  const fullPath = resolveSafeUploadPath(doc.storage_path);
  if (!fullPath) return res.status(404).json({ error: 'Stored file not found.' });
  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${doc.file_name}"`);
  return res.sendFile(fullPath);
});

// ==========================================
// STUDENT, TEACHER, TIMETABLE & HOMEWORK
// ==========================================

app.get('/api/students', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const scopedIds = getScopedStudentIds(user);
  const search = String(req.query.search || '').trim().toLowerCase();
  const classFilter = req.query.classId ? Number(req.query.classId) : null;

  let sql = `
    SELECT s.*, c.name as class_name, c.grade_level, u.email as student_email
    FROM students s
    JOIN classes c ON c.id = s.class_id
    LEFT JOIN users u ON u.id = s.user_id
    WHERE 1=1
  `;
  const params: (string | number)[] = [];

  if (scopedIds !== null) {
    if (scopedIds.length === 0) return res.json({ students: [] });
    sql += ` AND s.id IN (${scopedIds.map(() => '?').join(',')})`;
    params.push(...scopedIds);
  }
  if (classFilter) {
    sql += ` AND s.class_id = ?`;
    params.push(classFilter);
  }
  if (search) {
    sql += ` AND (LOWER(s.full_name) LIKE ? OR LOWER(s.roll_number) LIKE ? OR LOWER(s.guardian_name) LIKE ?)`;
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  sql += ` ORDER BY c.grade_level, s.roll_number`;

  const students = db.prepare(sql).all(...params);
  return res.json({ students });
});

app.post('/api/students', requireAuth, requireRoles('admin'), (req, res) => {
  const {
    rollNumber,
    fullName,
    dateOfBirth,
    gender,
    classId,
    section,
    parentUserId,
    guardianName,
    guardianPhone,
    guardianEmail,
    address,
  } = req.body ?? {};

  if (!rollNumber || !fullName || !dateOfBirth || !gender || !classId || !guardianName || !guardianPhone || !guardianEmail) {
    return res.status(400).json({ error: 'All required student and guardian fields must be provided.' });
  }
  const dup = db.prepare(`SELECT id FROM students WHERE roll_number = ?`).get(String(rollNumber).trim());
  if (dup) {
    return res.status(409).json({ error: 'A student with this roll number already exists.' });
  }
  const classRow = db.prepare(`SELECT id, section FROM classes WHERE id = ?`).get(Number(classId)) as { id: number; section: string } | undefined;
  if (!classRow) {
    return res.status(400).json({ error: 'Selected class does not exist.' });
  }

  const ins = db
    .prepare(
      `INSERT INTO students (
        roll_number, full_name, date_of_birth, gender, class_id, section,
        parent_user_id, guardian_name, guardian_phone, guardian_email, address, admission_date, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, date('now'), 'Active')`
    )
    .run(
      String(rollNumber).trim(),
      String(fullName).trim(),
      String(dateOfBirth).trim(),
      String(gender).trim(),
      classRow.id,
      String(section || classRow.section).trim(),
      parentUserId ? Number(parentUserId) : null,
      String(guardianName).trim(),
      String(guardianPhone).trim(),
      String(guardianEmail).trim().toLowerCase(),
      String(address || '').trim()
    );

  return res.status(201).json({ id: Number(ins.lastInsertRowid), message: 'Student profile created.' });
});

app.put('/api/students/:id', requireAuth, requireRoles('admin'), (req, res) => {
  const id = Number(req.params.id);
  const { fullName, classId, section, guardianName, guardianPhone, guardianEmail, status, address, parentUserId } = req.body ?? {};
  const existing = db.prepare(`SELECT id FROM students WHERE id = ?`).get(id);
  if (!existing) return res.status(404).json({ error: 'Student not found.' });

  db.prepare(
    `UPDATE students
     SET full_name = COALESCE(?, full_name),
         class_id = COALESCE(?, class_id),
         section = COALESCE(?, section),
         parent_user_id = ?,
         guardian_name = COALESCE(?, guardian_name),
         guardian_phone = COALESCE(?, guardian_phone),
         guardian_email = COALESCE(?, guardian_email),
         address = COALESCE(?, address),
         status = COALESCE(?, status)
     WHERE id = ?`
  ).run(
    fullName ? String(fullName).trim() : null,
    classId ? Number(classId) : null,
    section ? String(section).trim() : null,
    parentUserId !== undefined ? (parentUserId ? Number(parentUserId) : null) : null,
    guardianName ? String(guardianName).trim() : null,
    guardianPhone ? String(guardianPhone).trim() : null,
    guardianEmail ? String(guardianEmail).trim().toLowerCase() : null,
    address !== undefined ? String(address).trim() : null,
    status ? String(status).trim() : null,
    id
  );
  return res.json({ message: 'Student record updated.' });
});

app.delete('/api/students/:id', requireAuth, requireRoles('admin'), (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare(`DELETE FROM students WHERE id = ?`).run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'Student not found.' });
  return res.json({ message: 'Student deleted.' });
});

app.post('/api/teacher-assignments', requireAuth, requireRoles('admin'), (req, res) => {
  const { teacherUserId, classId, subjectId, isClassTeacher } = req.body ?? {};
  if (!teacherUserId || !classId || !subjectId) {
    return res.status(400).json({ error: 'Teacher, class, and subject are required.' });
  }
  try {
    db.prepare(
      `INSERT INTO teacher_assignments (teacher_user_id, class_id, subject_id, is_class_teacher) VALUES (?, ?, ?, ?)`
    ).run(Number(teacherUserId), Number(classId), Number(subjectId), isClassTeacher ? 1 : 0);
    return res.status(201).json({ message: 'Teacher assignment saved.' });
  } catch {
    return res.status(409).json({ error: 'This teacher is already assigned to this class and subject.' });
  }
});

app.delete('/api/teacher-assignments/:id', requireAuth, requireRoles('admin'), (req, res) => {
  db.prepare(`DELETE FROM teacher_assignments WHERE id = ?`).run(Number(req.params.id));
  return res.json({ message: 'Assignment removed.' });
});

app.get('/api/timetables', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const classId = req.query.classId ? Number(req.query.classId) : null;
  let sql = `
    SELECT t.*, c.name as class_name, s.name as subject_name, s.code as subject_code, u.full_name as teacher_name
    FROM timetables t
    JOIN classes c ON c.id = t.class_id
    JOIN subjects s ON s.id = t.subject_id
    JOIN users u ON u.id = t.teacher_user_id
    WHERE 1=1
  `;
  const params: (string | number)[] = [];
  if (user.role === 'student') {
    sql += ` AND t.class_id IN (SELECT class_id FROM students WHERE user_id = ?)`;
    params.push(user.id);
  } else if (user.role === 'parent') {
    sql += ` AND t.class_id IN (SELECT class_id FROM students WHERE parent_user_id = ?)`;
    params.push(user.id);
  } else if (user.role === 'teacher') {
    sql += ` AND t.teacher_user_id = ?`;
    params.push(user.id);
  }
  if (classId) {
    sql += ` AND t.class_id = ?`;
    params.push(classId);
  }
  sql += ` ORDER BY CASE t.day_of_week
    WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
    WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 ELSE 6 END, t.start_time`;

  return res.json({ timetables: db.prepare(sql).all(...params) });
});

app.post('/api/timetables', requireAuth, requireRoles('admin'), (req, res) => {
  const { classId, subjectId, teacherUserId, dayOfWeek, startTime, endTime, room } = req.body ?? {};
  if (!classId || !subjectId || !teacherUserId || !dayOfWeek || !startTime || !endTime) {
    return res.status(400).json({ error: 'All timetable slot fields are required.' });
  }
  db.prepare(
    `INSERT INTO timetables (class_id, subject_id, teacher_user_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(Number(classId), Number(subjectId), Number(teacherUserId), dayOfWeek, startTime, endTime, String(room || ''));
  return res.status(201).json({ message: 'Timetable slot added.' });
});

app.delete('/api/timetables/:id', requireAuth, requireRoles('admin'), (req, res) => {
  db.prepare(`DELETE FROM timetables WHERE id = ?`).run(Number(req.params.id));
  return res.json({ message: 'Timetable slot deleted.' });
});

app.get('/api/homework', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  let sql = `
    SELECT h.*, c.name as class_name, s.name as subject_name, u.full_name as teacher_name
    FROM homework h
    JOIN classes c ON c.id = h.class_id
    JOIN subjects s ON s.id = h.subject_id
    JOIN users u ON u.id = h.teacher_user_id
    WHERE 1=1
  `;
  const params: (string | number)[] = [];
  if (user.role === 'student') {
    sql += ` AND h.class_id IN (SELECT class_id FROM students WHERE user_id = ?)`;
    params.push(user.id);
  } else if (user.role === 'parent') {
    sql += ` AND h.class_id IN (SELECT class_id FROM students WHERE parent_user_id = ?)`;
    params.push(user.id);
  } else if (user.role === 'teacher') {
    const classIds = getTeacherAssignedClassIds(user.id);
    if (classIds.length === 0) return res.json({ homework: [] });
    sql += ` AND h.class_id IN (${classIds.map(() => '?').join(',')})`;
    params.push(...classIds);
  }
  sql += ` ORDER BY h.due_date ASC`;

  const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
  const subStmt = db.prepare(
    `SELECT hs.*, st.full_name as student_name FROM homework_submissions hs JOIN students st ON st.id = hs.student_id WHERE hs.homework_id = ?`
  );
  const enriched = rows.map((h) => ({
    ...h,
    submissions: subStmt.all(h.id as number),
  }));
  return res.json({ homework: enriched });
});

app.post('/api/homework', requireAuth, requireRoles('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const { classId, subjectId, title, description, dueDate, attachmentName } = req.body ?? {};
  if (!classId || !subjectId || !title || !description || !dueDate) {
    return res.status(400).json({ error: 'Class, subject, title, description, and due date are required.' });
  }
  if (user.role === 'teacher' && !teacherHasClassSubject(user.id, Number(classId), Number(subjectId))) {
    return res.status(403).json({ error: 'You can only assign homework to your assigned classes and subjects.' });
  }

  db.prepare(
    `INSERT INTO homework (class_id, subject_id, teacher_user_id, title, description, due_date, attachment_name) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    Number(classId),
    Number(subjectId),
    user.id,
    String(title).trim(),
    String(description).trim(),
    String(dueDate).trim(),
    attachmentName ? String(attachmentName).trim() : null
  );
  return res.status(201).json({ message: 'Homework assignment published.' });
});

app.post('/api/homework/:id/submit', requireAuth, requireRoles('student', 'parent'), (req: AuthenticatedRequest, res) => {
  const hwId = Number(req.params.id);
  const { studentId, submissionText } = req.body ?? {};
  const user = req.user!;

  let resolvedStudentId = studentId ? Number(studentId) : null;
  if (user.role === 'student') {
    const stu = db.prepare(`SELECT id FROM students WHERE user_id = ?`).get(user.id) as { id: number } | undefined;
    resolvedStudentId = stu?.id ?? null;
  }
  if (!resolvedStudentId || !canAccessStudent(user, resolvedStudentId)) {
    return res.status(403).json({ error: 'You do not have permission to submit for this student.' });
  }
  if (!submissionText || String(submissionText).trim().length < 3) {
    return res.status(400).json({ error: 'Please provide submission notes or work summary.' });
  }

  db.prepare(
    `INSERT INTO homework_submissions (homework_id, student_id, submission_text, status)
     VALUES (?, ?, ?, 'Submitted')
     ON CONFLICT(homework_id, student_id) DO UPDATE SET submission_text = excluded.submission_text, submitted_at = datetime('now')`
  ).run(hwId, resolvedStudentId, String(submissionText).trim());

  return res.json({ message: 'Homework submitted successfully.' });
});

// ==========================================
// ATTENDANCE & AUDIT TRAIL ROUTES
// ==========================================

app.get('/api/attendance', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const scopedIds = getScopedStudentIds(user);
  const classId = req.query.classId ? Number(req.query.classId) : null;
  const date = req.query.date ? String(req.query.date) : null;
  const studentId = req.query.studentId ? Number(req.query.studentId) : null;

  if (studentId && !canAccessStudent(user, studentId)) {
    return res.status(403).json({ error: 'You cannot view attendance records for this student.' });
  }
  if (user.role === 'teacher' && classId && !teacherHasClassSubject(user.id, classId)) {
    return res.status(403).json({ error: 'You can only view attendance for your assigned classes.' });
  }

  let sql = `
    SELECT a.*, st.full_name as student_name, st.roll_number, c.name as class_name, u.full_name as marked_by_name
    FROM attendance a
    JOIN students st ON st.id = a.student_id
    JOIN classes c ON c.id = a.class_id
    JOIN users u ON u.id = a.marked_by
    WHERE 1=1
  `;
  const params: (string | number)[] = [];
  if (scopedIds !== null) {
    if (scopedIds.length === 0) return res.json({ records: [], auditLogs: [] });
    sql += ` AND a.student_id IN (${scopedIds.map(() => '?').join(',')})`;
    params.push(...scopedIds);
  }
  if (classId) {
    sql += ` AND a.class_id = ?`;
    params.push(classId);
  }
  if (date) {
    sql += ` AND a.attendance_date = ?`;
    params.push(date);
  }
  if (studentId) {
    sql += ` AND a.student_id = ?`;
    params.push(studentId);
  }
  sql += ` ORDER BY a.attendance_date DESC, st.roll_number ASC`;

  const records = db.prepare(sql).all(...params);

  let auditSql = `
    SELECT l.*, st.full_name as student_name, st.roll_number, u.full_name as changed_by_name
    FROM attendance_audit_logs l
    JOIN students st ON st.id = l.student_id
    JOIN users u ON u.id = l.changed_by
    WHERE 1=1
  `;
  const auditParams: (string | number)[] = [];
  if (scopedIds !== null) {
    auditSql += ` AND l.student_id IN (${scopedIds.map(() => '?').join(',')})`;
    auditParams.push(...scopedIds);
  }
  auditSql += ` ORDER BY l.changed_at DESC LIMIT 50`;

  const auditLogs = db.prepare(auditSql).all(...auditParams);
  return res.json({ records, auditLogs });
});

app.post('/api/attendance', requireAuth, requireRoles('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const { classId, date, entries, changeReason } = req.body ?? {};
  if (!classId || !date || !Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'Class, date, and attendance entries are required.' });
  }
  const numClassId = Number(classId);
  if (user.role === 'teacher' && !teacherHasClassSubject(user.id, numClassId)) {
    return res.status(403).json({ error: 'You can only mark attendance for classes assigned to you.' });
  }

  const validStatuses = ['Present', 'Absent', 'Late', 'Excused'];
  const absenceEvents: Array<{ studentId: number; name: string; guardianName: string; guardianEmail: string; guardianPhone: string; className: string }> = [];

  for (const item of entries) {
    const stuId = Number(item.studentId);
    const status = String(item.status);
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid attendance status: ${status}` });
    }
    const stu = db
      .prepare(
        `SELECT s.id, s.class_id, s.full_name, s.guardian_name, s.guardian_email, s.guardian_phone, c.name as class_name
         FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ?`
      )
      .get(stuId) as
      | {
          id: number;
          class_id: number;
          full_name: string;
          guardian_name: string;
          guardian_email: string;
          guardian_phone: string;
          class_name: string;
        }
      | undefined;

    if (!stu || stu.class_id !== numClassId) {
      return res.status(400).json({ error: `Student ${stuId} does not belong to the selected class.` });
    }

    const existing = db
      .prepare(`SELECT id, status FROM attendance WHERE student_id = ? AND attendance_date = ?`)
      .get(stuId, date) as { id: number; status: string } | undefined;

    if (existing) {
      if (existing.status !== status || item.remarks) {
        db.prepare(
          `UPDATE attendance SET status = ?, remarks = ?, marked_by = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(status, String(item.remarks || '').trim(), user.id, existing.id);

        if (existing.status !== status) {
          db.prepare(
            `INSERT INTO attendance_audit_logs (attendance_id, student_id, attendance_date, previous_status, new_status, changed_by, change_reason)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).run(existing.id, stuId, date, existing.status, status, user.id, String(changeReason || 'Updated daily register'));
        }
      }
    } else {
      const ins = db
        .prepare(
          `INSERT INTO attendance (student_id, class_id, attendance_date, status, remarks, marked_by) VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(stuId, numClassId, date, status, String(item.remarks || '').trim(), user.id);

      db.prepare(
        `INSERT INTO attendance_audit_logs (attendance_id, student_id, attendance_date, previous_status, new_status, changed_by, change_reason)
         VALUES (?, ?, ?, NULL, ?, ?, ?)`
      ).run(Number(ins.lastInsertRowid), stuId, date, status, user.id, 'Initial daily attendance entry');
    }

    if (status === 'Absent') {
      absenceEvents.push({
        studentId: stu.id,
        name: stu.full_name,
        guardianName: stu.guardian_name,
        guardianEmail: stu.guardian_email,
        guardianPhone: stu.guardian_phone,
        className: stu.class_name,
      });
    }
  }

  const dispatched = [];
  for (const ev of absenceEvents) {
    const resEv = await dispatchIntegrationEvent(db, {
      eventKey: `absence:${ev.studentId}:${date}`,
      eventType: 'student_absent',
      recipientRole: 'parent',
      recipientName: ev.guardianName,
      recipientEmail: ev.guardianEmail,
      recipientPhone: ev.guardianPhone,
      whatsappTemplate: 'educonnect_absence_alert',
      whatsappParams: [ev.guardianName, ev.name, ev.className, date],
      emailSubject: `Absence Alert: ${ev.name} (${date})`,
      emailBody: `Dear ${ev.guardianName}, ${ev.name} (${ev.className}) was marked Absent on ${date}. Please contact the school office if this requires clarification.`,
      metadata: { student_id: ev.studentId, date, class_name: ev.className },
    });
    dispatched.push(resEv);
  }

  return res.json({
    message: `Attendance saved for ${entries.length} students on ${date}.`,
    absenceEventsGenerated: dispatched.length,
    dispatched,
  });
});

// ==========================================
// FEE MANAGEMENT & VERIFICATION ROUTES
// ==========================================

app.get('/api/fees/challans', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  if (user.role === 'teacher') {
    return res.status(403).json({ error: 'Teachers do not have access to student fee ledgers.' });
  }
  const scopedIds = getScopedStudentIds(user);

  let sql = `
    SELECT fc.*, st.full_name as student_name, st.roll_number, st.guardian_name, st.guardian_email, st.guardian_phone,
           c.name as class_name
    FROM fee_challans fc
    JOIN students st ON st.id = fc.student_id
    JOIN classes c ON c.id = st.class_id
    WHERE 1=1
  `;
  const params: (string | number)[] = [];
  if (scopedIds !== null) {
    if (scopedIds.length === 0) return res.json({ challans: [] });
    sql += ` AND fc.student_id IN (${scopedIds.map(() => '?').join(',')})`;
    params.push(...scopedIds);
  }
  sql += ` ORDER BY fc.created_at DESC`;

  const challans = db.prepare(sql).all(...params) as Record<string, unknown>[];
  const subStmt = db.prepare(
    `SELECT fs.*, u1.full_name as submitted_by_name, u2.full_name as verified_by_name
     FROM fee_submissions fs
     JOIN users u1 ON u1.id = fs.submitted_by
     LEFT JOIN users u2 ON u2.id = fs.verified_by
     WHERE fs.challan_id = ?
     ORDER BY fs.submitted_at DESC`
  );

  const enriched = challans.map((ch) => ({
    ...ch,
    submissions: subStmt.all(ch.id as number),
  }));

  return res.json({ challans: enriched });
});

app.post('/api/fees/challans', requireAuth, requireRoles('admin', 'accountant'), async (req: AuthenticatedRequest, res) => {
  const { studentId, billingMonth, dueDate, tuitionFee, labFee, transportFee, discountAmount, lateFee, notes } = req.body ?? {};
  if (!studentId || !billingMonth || !dueDate) {
    return res.status(400).json({ error: 'Student, billing month, and due date are required.' });
  }
  const stu = db.prepare(`SELECT * FROM students WHERE id = ?`).get(Number(studentId)) as Record<string, unknown> | undefined;
  if (!stu) return res.status(404).json({ error: 'Student not found.' });

  const tuition = Math.max(0, Number(tuitionFee || 0));
  const lab = Math.max(0, Number(labFee || 0));
  const transport = Math.max(0, Number(transportFee || 0));
  const discount = Math.max(0, Number(discountAmount || 0));
  const late = Math.max(0, Number(lateFee || 0));
  const total = Math.max(0, tuition + lab + transport + late - discount);
  const challanNumber = `CH-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${crypto.randomInt(1000, 9999)}`;

  const ins = db
    .prepare(
      `INSERT INTO fee_challans (
        challan_number, student_id, billing_month, due_date, tuition_fee, lab_fee,
        transport_fee, discount_amount, late_fee, total_amount, status, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`
    )
    .run(
      challanNumber,
      Number(studentId),
      String(billingMonth).trim(),
      String(dueDate).trim(),
      tuition,
      lab,
      transport,
      discount,
      late,
      total,
      String(notes || '').trim(),
      req.user!.id
    );

  await dispatchIntegrationEvent(db, {
    eventKey: `fee_upcoming:${challanNumber}`,
    eventType: 'fee_upcoming',
    recipientRole: 'parent',
    recipientName: stu.guardian_name as string,
    recipientEmail: stu.guardian_email as string,
    recipientPhone: stu.guardian_phone as string,
    whatsappTemplate: 'educonnect_fee_challan_issued',
    whatsappParams: [
      stu.guardian_name as string,
      stu.full_name as string,
      challanNumber,
      `PKR ${total.toLocaleString()}`,
      String(dueDate),
    ],
    emailSubject: `Fee Challan Issued (${challanNumber}) — ${stu.full_name}`,
    emailBody: `Dear ${stu.guardian_name}, fee challan ${challanNumber} for ${billingMonth} totaling PKR ${total.toLocaleString()} is due on ${dueDate}.`,
    metadata: { challan_number: challanNumber, student_id: stu.id, total_amount: total },
  });

  return res.status(201).json({ id: Number(ins.lastInsertRowid), challanNumber, message: 'Fee challan generated.' });
});

app.post('/api/fees/challans/bulk', requireAuth, requireRoles('admin', 'accountant'), async (req: AuthenticatedRequest, res) => {
  const { classId, billingMonth, dueDate, tuitionFee, labFee, transportFee, notes } = req.body ?? {};
  if (!classId || !billingMonth || !dueDate) {
    return res.status(400).json({ error: 'Class, billing month, and due date are required.' });
  }
  const students = db.prepare(`SELECT * FROM students WHERE class_id = ? AND status = 'Active'`).all(Number(classId)) as Record<string, unknown>[];
  if (students.length === 0) {
    return res.status(400).json({ error: 'No active students found in the selected class.' });
  }

  const tuition = Math.max(0, Number(tuitionFee || 0));
  const lab = Math.max(0, Number(labFee || 0));
  const transport = Math.max(0, Number(transportFee || 0));
  const total = tuition + lab + transport;
  let created = 0;

  for (const stu of students) {
    const dup = db
      .prepare(`SELECT id FROM fee_challans WHERE student_id = ? AND billing_month = ?`)
      .get(stu.id as number, String(billingMonth).trim());
    if (dup) continue;

    const challanNumber = `CH-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${crypto.randomInt(1000, 9999)}`;
    db.prepare(
      `INSERT INTO fee_challans (
        challan_number, student_id, billing_month, due_date, tuition_fee, lab_fee,
        transport_fee, discount_amount, late_fee, total_amount, status, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'Pending', ?, ?)`
    ).run(challanNumber, stu.id as number, String(billingMonth).trim(), String(dueDate).trim(), tuition, lab, transport, total, String(notes || '').trim(), req.user!.id);
    created++;
  }

  return res.status(201).json({ created, message: `Generated ${created} monthly challans for the class.` });
});

app.post('/api/fees/challans/:id/submit', requireAuth, requireRoles('parent', 'student', 'admin'), (req: AuthenticatedRequest, res) => {
  const challanId = Number(req.params.id);
  const { paymentChannel, transactionRef, paidAmount, receiptFile, submissionNotes } = req.body ?? {};

  const challan = db.prepare(`SELECT * FROM fee_challans WHERE id = ?`).get(challanId) as
    | { id: number; student_id: number; status: string; total_amount: number }
    | undefined;
  if (!challan) return res.status(404).json({ error: 'Fee challan not found.' });
  if (!canAccessStudent(req.user!, challan.student_id)) {
    return res.status(403).json({ error: 'You cannot submit payment proof for this challan.' });
  }
  if (challan.status === 'Paid') {
    return res.status(400).json({ error: 'This challan has already been verified and paid.' });
  }

  const validChannels = ['JazzCash', 'Easypaisa', 'HBL Bank', 'Meezan / IBFT'];
  if (!validChannels.includes(paymentChannel)) {
    return res.status(400).json({ error: 'Please select a valid payment channel.' });
  }
  if (!transactionRef || String(transactionRef).trim().length < 5) {
    return res.status(400).json({ error: 'Please enter a valid transaction reference ID (at least 5 characters).' });
  }
  const amount = Number(paidAmount);
  if (Number.isNaN(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Paid amount must be greater than zero.' });
  }
  if (!receiptFile || !receiptFile.base64Data || !receiptFile.mimeType || !receiptFile.fileName) {
    return res.status(400).json({ error: 'Please upload a valid receipt image (PNG/JPEG) or PDF.' });
  }

  let saved;
  try {
    saved = saveValidatedUpload('receipts', {
      fileName: receiptFile.fileName,
      mimeType: receiptFile.mimeType,
      base64Data: receiptFile.base64Data,
    });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid receipt file.' });
  }

  db.prepare(
    `INSERT INTO fee_submissions (
      challan_id, submitted_by, payment_channel, transaction_ref, paid_amount,
      receipt_file_name, receipt_storage_path, submission_notes, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Under Review')`
  ).run(
    challanId,
    req.user!.id,
    paymentChannel,
    String(transactionRef).trim(),
    amount,
    saved.safeOriginalName,
    saved.relativePath,
    String(submissionNotes || '').trim()
  );

  // IMPORTANT: Status becomes 'Under Review', NEVER 'Paid' until accountant/admin verifies
  db.prepare(`UPDATE fee_challans SET status = 'Under Review' WHERE id = ?`).run(challanId);

  return res.status(201).json({
    message: 'Payment receipt submitted for Accountant verification. Challan status is now Under Review.',
  });
});

app.post('/api/fees/submissions/:id/verify', requireAuth, requireRoles('accountant', 'admin'), async (req: AuthenticatedRequest, res) => {
  const submissionId = Number(req.params.id);
  const { decision, rejectionReason } = req.body ?? {};
  if (decision !== 'Verified' && decision !== 'Rejected') {
    return res.status(400).json({ error: 'Decision must be Verified or Rejected.' });
  }
  if (decision === 'Rejected' && (!rejectionReason || String(rejectionReason).trim().length < 4)) {
    return res.status(400).json({ error: 'Please provide a rejection reason so the parent can resubmit.' });
  }

  const sub = db
    .prepare(
      `SELECT fs.*, fc.challan_number, fc.total_amount, fc.billing_month,
              st.id as stu_id, st.full_name as student_name, st.guardian_name, st.guardian_email, st.guardian_phone
       FROM fee_submissions fs
       JOIN fee_challans fc ON fc.id = fs.challan_id
       JOIN students st ON st.id = fc.student_id
       WHERE fs.id = ?`
    )
    .get(submissionId) as Record<string, unknown> | undefined;

  if (!sub) return res.status(404).json({ error: 'Submission not found.' });

  if (decision === 'Verified') {
    db.prepare(
      `UPDATE fee_submissions SET status = 'Verified', verified_by = ?, verified_at = datetime('now'), rejection_reason = '' WHERE id = ?`
    ).run(req.user!.id, submissionId);
    db.prepare(`UPDATE fee_challans SET status = 'Paid' WHERE id = ?`).run(sub.challan_id as number);

    const webhook = await dispatchIntegrationEvent(db, {
      eventKey: `payment_verified:${sub.challan_number}:${submissionId}`,
      eventType: 'payment_verified',
      recipientRole: 'parent',
      recipientName: sub.guardian_name as string,
      recipientEmail: sub.guardian_email as string,
      recipientPhone: sub.guardian_phone as string,
      whatsappTemplate: 'educonnect_payment_verified',
      whatsappParams: [
        sub.guardian_name as string,
        sub.student_name as string,
        sub.challan_number as string,
        `PKR ${Number(sub.paid_amount).toLocaleString()}`,
      ],
      emailSubject: `Payment Verified — Challan ${sub.challan_number}`,
      emailBody: `Dear ${sub.guardian_name}, your payment of PKR ${Number(sub.paid_amount).toLocaleString()} (Ref: ${sub.transaction_ref}) for ${sub.student_name} has been verified. Receipt is now downloadable in EduConnect.`,
      metadata: { challan_number: sub.challan_number, transaction_ref: sub.transaction_ref },
    });

    return res.json({ message: 'Payment verified and challan marked Paid.', webhook });
  }

  db.prepare(
    `UPDATE fee_submissions SET status = 'Rejected', verified_by = ?, verified_at = datetime('now'), rejection_reason = ? WHERE id = ?`
  ).run(req.user!.id, String(rejectionReason).trim(), submissionId);
  db.prepare(`UPDATE fee_challans SET status = 'Rejected' WHERE id = ?`).run(sub.challan_id as number);

  return res.json({ message: 'Submission rejected. Parent can resubmit corrected payment proof.' });
});

app.post('/api/fees/trigger-overdue-reminders', requireAuth, requireRoles('accountant', 'admin'), async (_req, res) => {
  const overdueRows = db
    .prepare(
      `SELECT fc.challan_number, fc.total_amount, fc.due_date, fc.billing_month,
              st.id as student_id, st.full_name as student_name, st.guardian_name, st.guardian_email, st.guardian_phone
       FROM fee_challans fc
       JOIN students st ON st.id = fc.student_id
       WHERE fc.status IN ('Overdue', 'Pending') AND fc.due_date < date('now')`
    )
    .all() as Record<string, unknown>[];

  const results = [];
  for (const row of overdueRows) {
    db.prepare(`UPDATE fee_challans SET status = 'Overdue' WHERE challan_number = ? AND status = 'Pending'`).run(
      row.challan_number as string
    );
    const ev = await dispatchIntegrationEvent(db, {
      eventKey: `fee_overdue:${row.challan_number}:${new Date().toISOString().slice(0, 10)}`,
      eventType: 'fee_overdue',
      recipientRole: 'parent',
      recipientName: row.guardian_name as string,
      recipientEmail: row.guardian_email as string,
      recipientPhone: row.guardian_phone as string,
      whatsappTemplate: 'educonnect_fee_overdue',
      whatsappParams: [
        row.guardian_name as string,
        row.student_name as string,
        row.challan_number as string,
        `PKR ${Number(row.total_amount).toLocaleString()}`,
        row.due_date as string,
      ],
      emailSubject: `Overdue Fee Reminder — ${row.challan_number}`,
      emailBody: `Dear ${row.guardian_name}, fee challan ${row.challan_number} (${row.billing_month}) of PKR ${Number(row.total_amount).toLocaleString()} was due on ${row.due_date}.`,
      metadata: { challan_number: row.challan_number },
    });
    results.push(ev);
  }
  return res.json({ count: results.length, results });
});

app.get('/api/fees/receipts/:submissionId', requireAuth, (req: AuthenticatedRequest, res) => {
  const subId = Number(req.params.submissionId);
  const row = db
    .prepare(
      `SELECT fs.receipt_file_name, fs.receipt_storage_path, fc.student_id
       FROM fee_submissions fs JOIN fee_challans fc ON fc.id = fs.challan_id WHERE fs.id = ?`
    )
    .get(subId) as { receipt_file_name: string; receipt_storage_path: string; student_id: number } | undefined;

  if (!row) return res.status(404).json({ error: 'Receipt not found.' });
  if (req.user!.role !== 'admin' && req.user!.role !== 'accountant' && !canAccessStudent(req.user!, row.student_id)) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  const fullPath = resolveSafeUploadPath(row.receipt_storage_path);
  if (!fullPath) {
    return res.status(404).json({ error: 'Uploaded receipt file is only stored for newly uploaded submissions.' });
  }
  res.setHeader('Content-Disposition', `attachment; filename="${row.receipt_file_name}"`);
  return res.sendFile(fullPath);
});

// ==========================================
// ACADEMIC MANAGEMENT & GRADING ROUTES
// ==========================================

app.get('/api/academics/grading-rules', requireAuth, (_req, res) => {
  const rules = db.prepare(`SELECT * FROM grading_rules ORDER BY sort_order ASC`).all();
  return res.json({ rules });
});

app.put('/api/academics/grading-rules', requireAuth, requireRoles('admin'), (req, res) => {
  const { rules } = req.body ?? {};
  if (!Array.isArray(rules) || rules.length === 0) {
    return res.status(400).json({ error: 'Grading rules array is required.' });
  }
  const stmt = db.prepare(
    `UPDATE grading_rules SET min_percentage = ?, max_percentage = ?, gpa_points = ?, remarks = ? WHERE id = ?`
  );
  for (const r of rules) {
    stmt.run(Number(r.min_percentage), Number(r.max_percentage), Number(r.gpa_points), String(r.remarks || ''), Number(r.id));
  }
  // Recalculate existing marks cleanly
  const allMarks = db.prepare(`SELECT id, percentage FROM assessment_marks`).all() as { id: number; percentage: number }[];
  const updateMark = db.prepare(`UPDATE assessment_marks SET grade_label = ? WHERE id = ?`);
  for (const m of allMarks) {
    updateMark.run(calculateGradeFromRules(m.percentage), m.id);
  }
  return res.json({ message: 'Grading rules updated and grades recalculated.' });
});

app.get('/api/academics/assessments', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const scopedIds = getScopedStudentIds(user);

  let sql = `
    SELECT a.*, c.name as class_name, s.name as subject_name, s.code as subject_code, u.full_name as teacher_name
    FROM assessments a
    JOIN classes c ON c.id = a.class_id
    JOIN subjects s ON s.id = a.subject_id
    JOIN users u ON u.id = a.teacher_user_id
    WHERE 1=1
  `;
  const params: (string | number)[] = [];

  if (user.role === 'teacher') {
    const classIds = getTeacherAssignedClassIds(user.id);
    if (classIds.length === 0) return res.json({ assessments: [], marks: [] });
    sql += ` AND a.class_id IN (${classIds.map(() => '?').join(',')})`;
    params.push(...classIds);
  } else if (user.role === 'parent' || user.role === 'student') {
    sql += ` AND a.is_published = 1 AND a.class_id IN (
      SELECT DISTINCT class_id FROM students WHERE ${
        scopedIds && scopedIds.length > 0 ? `id IN (${scopedIds.map(() => '?').join(',')})` : '1=0'
      }
    )`;
    if (scopedIds && scopedIds.length > 0) params.push(...scopedIds);
  }
  sql += ` ORDER BY a.assessment_date DESC`;
  const assessments = db.prepare(sql).all(...params);

  let marksSql = `
    SELECT am.*, st.full_name as student_name, st.roll_number, a.title as assessment_title,
           a.assessment_type, a.max_marks, a.assessment_date, a.is_published, a.class_id,
           s.name as subject_name, c.name as class_name
    FROM assessment_marks am
    JOIN assessments a ON a.id = am.assessment_id
    JOIN students st ON st.id = am.student_id
    JOIN subjects s ON s.id = a.subject_id
    JOIN classes c ON c.id = a.class_id
    WHERE 1=1
  `;
  const marksParams: (string | number)[] = [];
  if (scopedIds !== null) {
    if (scopedIds.length === 0) return res.json({ assessments, marks: [] });
    marksSql += ` AND am.student_id IN (${scopedIds.map(() => '?').join(',')})`;
    marksParams.push(...scopedIds);
  }
  if (user.role === 'parent' || user.role === 'student') {
    marksSql += ` AND a.is_published = 1`;
  }
  marksSql += ` ORDER BY a.assessment_date DESC, st.roll_number ASC`;

  const marks = db.prepare(marksSql).all(...marksParams);
  return res.json({ assessments, marks });
});

app.post('/api/academics/assessments', requireAuth, requireRoles('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const { classId, subjectId, title, assessmentType, assessmentDate, maxMarks, isPublished } = req.body ?? {};
  if (!classId || !subjectId || !title || !assessmentType || !assessmentDate || !maxMarks) {
    return res.status(400).json({ error: 'All assessment fields are required.' });
  }
  if (user.role === 'teacher' && !teacherHasClassSubject(user.id, Number(classId), Number(subjectId))) {
    return res.status(403).json({ error: 'You can only create assessments for your assigned classes and subjects.' });
  }
  const max = Number(maxMarks);
  if (Number.isNaN(max) || max <= 0) {
    return res.status(400).json({ error: 'Max marks must be greater than zero.' });
  }

  const ins = db
    .prepare(
      `INSERT INTO assessments (class_id, subject_id, teacher_user_id, title, assessment_type, assessment_date, max_marks, is_published)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(Number(classId), Number(subjectId), user.id, String(title).trim(), assessmentType, assessmentDate, max, isPublished ? 1 : 0);

  return res.status(201).json({ id: Number(ins.lastInsertRowid), message: 'Assessment created.' });
});

app.patch('/api/academics/assessments/:id/publish', requireAuth, requireRoles('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { isPublished } = req.body ?? {};
  const ass = db.prepare(`SELECT * FROM assessments WHERE id = ?`).get(id) as { class_id: number; subject_id: number } | undefined;
  if (!ass) return res.status(404).json({ error: 'Assessment not found.' });
  if (req.user!.role === 'teacher' && !teacherHasClassSubject(req.user!.id, ass.class_id, ass.subject_id)) {
    return res.status(403).json({ error: 'You do not have permission to update this assessment.' });
  }
  db.prepare(`UPDATE assessments SET is_published = ? WHERE id = ?`).run(isPublished ? 1 : 0, id);
  return res.json({ message: isPublished ? 'Results published to parents and students.' : 'Results reverted to draft.' });
});

app.post('/api/academics/marks', requireAuth, requireRoles('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const { assessmentId, entries } = req.body ?? {};
  if (!assessmentId || !Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'Assessment ID and student marks are required.' });
  }
  const ass = db.prepare(`SELECT * FROM assessments WHERE id = ?`).get(Number(assessmentId)) as
    | { id: number; class_id: number; subject_id: number; max_marks: number }
    | undefined;
  if (!ass) return res.status(404).json({ error: 'Assessment not found.' });
  if (user.role === 'teacher' && !teacherHasClassSubject(user.id, ass.class_id, ass.subject_id)) {
    return res.status(403).json({ error: 'You cannot enter marks for an unassigned class or subject.' });
  }

  const upsert = db.prepare(
    `INSERT INTO assessment_marks (assessment_id, student_id, marks_obtained, percentage, grade_label, teacher_remarks)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(assessment_id, student_id) DO UPDATE SET
       marks_obtained = excluded.marks_obtained,
       percentage = excluded.percentage,
       grade_label = excluded.grade_label,
       teacher_remarks = excluded.teacher_remarks,
       updated_at = datetime('now')`
  );

  for (const item of entries) {
    const stuId = Number(item.studentId);
    const marks = Number(item.marksObtained);
    if (Number.isNaN(marks) || marks < 0 || marks > ass.max_marks) {
      return res.status(400).json({ error: `Marks for student ${stuId} must be between 0 and ${ass.max_marks}.` });
    }
    const pct = Number(((marks / ass.max_marks) * 100).toFixed(2));
    const grade = calculateGradeFromRules(pct);
    upsert.run(ass.id, stuId, marks, pct, grade, String(item.teacherRemarks || '').trim());
  }

  return res.json({ message: `Marks saved for ${entries.length} students.` });
});

// ==========================================
// ANNOUNCEMENTS & COMMUNICATION ROUTES
// ==========================================

app.get('/api/announcements', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const scopedIds = getScopedStudentIds(user);

  let sql = `
    SELECT a.*, u.full_name as author_name, u.role as author_role, c.name as target_class_name,
           CASE WHEN ar.id IS NOT NULL THEN 1 ELSE 0 END as is_read
    FROM announcements a
    JOIN users u ON u.id = a.author_user_id
    LEFT JOIN classes c ON c.id = a.target_class_id
    LEFT JOIN announcement_reads ar ON ar.announcement_id = a.id AND ar.user_id = ?
    WHERE 1=1
  `;
  const params: (string | number)[] = [user.id];

  if (user.role === 'parent' || user.role === 'student') {
    sql += ` AND (a.scope = 'school' OR a.target_class_id IN (
      SELECT DISTINCT class_id FROM students WHERE ${
        scopedIds && scopedIds.length > 0 ? `id IN (${scopedIds.map(() => '?').join(',')})` : '1=0'
      }
    ))`;
    if (scopedIds && scopedIds.length > 0) params.push(...scopedIds);
  } else if (user.role === 'teacher') {
    const classIds = getTeacherAssignedClassIds(user.id);
    sql += ` AND (a.scope = 'school' ${
      classIds.length > 0 ? `OR a.target_class_id IN (${classIds.map(() => '?').join(',')})` : ''
    })`;
    params.push(...classIds);
  }
  sql += ` ORDER BY a.published_at DESC`;

  return res.json({ announcements: db.prepare(sql).all(...params) });
});

app.post('/api/announcements', requireAuth, requireRoles('admin', 'teacher'), async (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const { title, body, scope, targetClassId, priority, attachmentName } = req.body ?? {};
  if (!title || !body) {
    return res.status(400).json({ error: 'Announcement title and message body are required.' });
  }
  const effectiveScope = user.role === 'admin' && scope === 'school' ? 'school' : 'class';
  if (effectiveScope === 'class' && !targetClassId) {
    return res.status(400).json({ error: 'Target class is required for class-specific notices.' });
  }
  if (user.role === 'teacher' && scope === 'school') {
    return res.status(403).json({ error: 'Only Administrators can publish school-wide announcements.' });
  }
  if (user.role === 'teacher' && !teacherHasClassSubject(user.id, Number(targetClassId))) {
    return res.status(403).json({ error: 'You can only publish notices to your assigned classes.' });
  }

  const ins = db
    .prepare(
      `INSERT INTO announcements (title, body, scope, target_class_id, priority, attachment_name, author_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      String(title).trim(),
      String(body).trim(),
      effectiveScope,
      effectiveScope === 'class' ? Number(targetClassId) : null,
      ['High', 'Normal', 'Low'].includes(priority) ? priority : 'Normal',
      attachmentName ? String(attachmentName).trim() : null,
      user.id
    );

  const annId = Number(ins.lastInsertRowid);
  const recipients =
    effectiveScope === 'school'
      ? (db.prepare(`SELECT DISTINCT guardian_name, guardian_email, guardian_phone FROM students WHERE status = 'Active'`).all() as {
          guardian_name: string;
          guardian_email: string;
          guardian_phone: string;
        }[])
      : (db.prepare(`SELECT DISTINCT guardian_name, guardian_email, guardian_phone FROM students WHERE class_id = ? AND status = 'Active'`).all(Number(targetClassId)) as {
          guardian_name: string;
          guardian_email: string;
          guardian_phone: string;
        }[]);

  let eventsCreated = 0;
  for (const r of recipients) {
    await dispatchIntegrationEvent(db, {
      eventKey: `announcement:${annId}:${r.guardian_email}`,
      eventType: 'announcement_published',
      recipientRole: 'parent',
      recipientName: r.guardian_name,
      recipientEmail: r.guardian_email,
      recipientPhone: r.guardian_phone,
      whatsappTemplate: 'educonnect_announcement',
      whatsappParams: [r.guardian_name, String(title).trim(), String(body).trim().slice(0, 120)],
      emailSubject: `[EduConnect Notice] ${String(title).trim()}`,
      emailBody: `Dear ${r.guardian_name},\n\n${String(body).trim()}`,
      metadata: { announcement_id: annId, scope: effectiveScope, priority: priority || 'Normal' },
    });
    eventsCreated++;
  }

  return res.status(201).json({ id: annId, eventsCreated, message: 'Announcement published.' });
});

app.post('/api/announcements/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
  const annId = Number(req.params.id);
  db.prepare(`INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id) VALUES (?, ?)`).run(
    annId,
    req.user!.id
  );
  return res.json({ message: 'Marked as read.' });
});

// ==========================================
// N8N, WHATSAPP & EMAIL INTEGRATION ROUTES
// ==========================================

app.get('/api/integrations/status', requireAuth, requireRoles('admin', 'accountant'), (_req, res) => {
  return res.json({
    config: getIntegrationStatusSummary(),
    events: db.prepare(`SELECT * FROM integration_events ORDER BY created_at DESC LIMIT 100`).all(),
  });
});

app.post('/api/integrations/events/:eventId/retry', requireAuth, requireRoles('admin'), async (req, res) => {
  const eventId = req.params.eventId;
  const row = db.prepare(`SELECT * FROM integration_events WHERE event_id = ?`).get(eventId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return res.status(404).json({ error: 'Event not found.' });

  const n8nUrl = process.env.N8N_WEBHOOK_URL?.trim() || '';
  if (!n8nUrl) {
    return res.status(400).json({
      error: 'N8N_WEBHOOK_URL is not configured in environment variables. Delivery cannot be simulated.',
    });
  }

  const secret = process.env.N8N_WEBHOOK_SECRET?.trim() || '';
  const payloadJson = row.payload_json as string;
  const sig = secret ? crypto.createHmac('sha256', secret).update(payloadJson).digest('hex') : '';

  try {
    const resp = await fetch(n8nUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-EduConnect-Event-Id': eventId,
        ...(secret ? { Authorization: `Bearer ${secret}`, 'X-EduConnect-Signature': `sha256=${sig}` } : {}),
      },
      body: payloadJson,
    });
    if (resp.ok) {
      db.prepare(
        `UPDATE integration_events SET delivery_status = 'delivered', attempts = attempts + 1, last_http_status = ?, last_error = NULL, delivered_at = datetime('now') WHERE event_id = ?`
      ).run(resp.status, eventId);
      return res.json({ message: `Event ${eventId} delivered successfully (HTTP ${resp.status}).` });
    }
    db.prepare(
      `UPDATE integration_events SET delivery_status = 'failed', attempts = attempts + 1, last_http_status = ?, last_error = ? WHERE event_id = ?`
    ).run(resp.status, `HTTP ${resp.status}`, eventId);
    return res.status(502).json({ error: `n8n webhook returned HTTP ${resp.status}.` });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    db.prepare(
      `UPDATE integration_events SET delivery_status = 'failed', attempts = attempts + 1, last_error = ? WHERE event_id = ?`
    ).run(msg, eventId);
    return res.status(502).json({ error: `Delivery failed: ${msg}` });
  }
});

// Confirmed gateway/n8n payment callback endpoint
app.post('/api/webhooks/payment-callback', (req, res) => {
  const secret = process.env.N8N_WEBHOOK_SECRET?.trim();
  const provided = req.headers['x-educonnect-secret'];
  if (!secret || provided !== secret) {
    return res.status(401).json({ error: 'Unauthorized webhook signature.' });
  }
  const { challanNumber, transactionRef, gatewayStatus } = req.body ?? {};
  if (!challanNumber || gatewayStatus !== 'CONFIRMED') {
    return res.status(400).json({ error: 'Confirmed gateway payload required.' });
  }
  const info = db
    .prepare(`UPDATE fee_challans SET status = 'Paid', notes = notes || ' | Confirmed via gateway callback ref: ' || ? WHERE challan_number = ?`)
    .run(String(transactionRef || 'GATEWAY'), String(challanNumber));
  if (info.changes === 0) return res.status(404).json({ error: 'Challan not found.' });
  return res.json({ ok: true, challanNumber, status: 'Paid' });
});

app.get('/api/integrations/workflow/:name', requireAuth, requireRoles('admin'), (req, res) => {
  const safeName = req.params.name === 'fee-reminders' ? 'educonnect-whatsapp-fee-reminders.json' : 'educonnect-master-notifications.json';
  const filePath = path.resolve(process.cwd(), 'n8n', safeName);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Workflow template not found.' });
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  return res.sendFile(filePath);
});

// ==========================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC
// ==========================================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EduConnect server running at http://localhost:${PORT}`);
  });
}

startServer();
