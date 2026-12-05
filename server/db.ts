import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'educonnect.db');

let _db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (_db) return _db;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  initSchema(db);
  seedDatabase(db);
  _db = db;
  return db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('parent', 'student', 'teacher', 'admin', 'accountant')),
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      email_verified INTEGER NOT NULL DEFAULT 1,
      reset_token_hash TEXT,
      reset_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      grade_level TEXT NOT NULL,
      section TEXT NOT NULL,
      room_number TEXT NOT NULL DEFAULT '',
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      UNIQUE (grade_level, section, academic_year)
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      department TEXT NOT NULL,
      max_marks INTEGER NOT NULL DEFAULT 100
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      roll_number TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      date_of_birth TEXT NOT NULL,
      gender TEXT NOT NULL,
      class_id INTEGER NOT NULL REFERENCES classes(id),
      section TEXT NOT NULL,
      parent_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      guardian_name TEXT NOT NULL,
      guardian_phone TEXT NOT NULL,
      guardian_email TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      admission_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active'
    );

    CREATE TABLE IF NOT EXISTS teacher_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      is_class_teacher INTEGER NOT NULL DEFAULT 0,
      UNIQUE (teacher_user_id, class_id, subject_id)
    );

    CREATE TABLE IF NOT EXISTS timetables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      teacher_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day_of_week TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS homework (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      teacher_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      due_date TEXT NOT NULL,
      attachment_name TEXT,
      attachment_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS homework_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      homework_id INTEGER NOT NULL REFERENCES homework(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      submission_text TEXT NOT NULL,
      attachment_name TEXT,
      submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
      status TEXT NOT NULL DEFAULT 'Submitted',
      UNIQUE (homework_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS admissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_number TEXT NOT NULL UNIQUE,
      parent_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      parent_name TEXT NOT NULL,
      parent_email TEXT NOT NULL,
      parent_phone TEXT NOT NULL,
      parent_phone_verified INTEGER NOT NULL DEFAULT 0,
      address TEXT NOT NULL,
      child_name TEXT NOT NULL,
      child_dob TEXT NOT NULL,
      child_gender TEXT NOT NULL,
      applying_grade TEXT NOT NULL,
      previous_school TEXT NOT NULL DEFAULT '',
      medical_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending Review' CHECK (status IN ('Pending Review', 'Under Verification', 'Approved', 'Rejected')),
      admin_remarks TEXT NOT NULL DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id),
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admission_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admission_id INTEGER NOT NULL REFERENCES admissions(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      storage_path TEXT NOT NULL,
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      attendance_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Present', 'Absent', 'Late', 'Excused')),
      remarks TEXT NOT NULL DEFAULT '',
      marked_by INTEGER NOT NULL REFERENCES users(id),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (student_id, attendance_date)
    );

    CREATE TABLE IF NOT EXISTS attendance_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attendance_id INTEGER NOT NULL REFERENCES attendance(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      attendance_date TEXT NOT NULL,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      changed_by INTEGER NOT NULL REFERENCES users(id),
      change_reason TEXT NOT NULL DEFAULT '',
      changed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fee_challans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challan_number TEXT NOT NULL UNIQUE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      billing_month TEXT NOT NULL,
      due_date TEXT NOT NULL,
      tuition_fee REAL NOT NULL DEFAULT 0,
      lab_fee REAL NOT NULL DEFAULT 0,
      transport_fee REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      late_fee REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Under Review', 'Paid', 'Overdue', 'Rejected')),
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fee_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challan_id INTEGER NOT NULL REFERENCES fee_challans(id) ON DELETE CASCADE,
      submitted_by INTEGER NOT NULL REFERENCES users(id),
      payment_channel TEXT NOT NULL,
      transaction_ref TEXT NOT NULL,
      paid_amount REAL NOT NULL,
      receipt_file_name TEXT NOT NULL,
      receipt_storage_path TEXT NOT NULL,
      submission_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Under Review' CHECK (status IN ('Under Review', 'Verified', 'Rejected')),
      verified_by INTEGER REFERENCES users(id),
      verified_at TEXT,
      rejection_reason TEXT NOT NULL DEFAULT '',
      submitted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS grading_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grade_label TEXT NOT NULL UNIQUE,
      min_percentage REAL NOT NULL,
      max_percentage REAL NOT NULL,
      gpa_points REAL NOT NULL,
      remarks TEXT NOT NULL,
      sort_order INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      teacher_user_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      assessment_type TEXT NOT NULL CHECK (assessment_type IN ('Quiz', 'Test', 'Assignment', 'Midterm', 'Final')),
      assessment_date TEXT NOT NULL,
      max_marks REAL NOT NULL,
      is_published INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS assessment_marks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      marks_obtained REAL NOT NULL,
      percentage REAL NOT NULL,
      grade_label TEXT NOT NULL,
      teacher_remarks TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (assessment_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      scope TEXT NOT NULL CHECK (scope IN ('school', 'class')),
      target_class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
      priority TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('High', 'Normal', 'Low')),
      attachment_name TEXT,
      attachment_url TEXT,
      author_user_id INTEGER NOT NULL REFERENCES users(id),
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcement_reads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      announcement_id INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      read_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (announcement_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS integration_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL UNIQUE,
      event_key TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL,
      recipient_role TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      channel TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      whatsapp_template TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_http_status INTEGER,
      last_error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      delivered_at TEXT
    );
  `);
}

function seedDatabase(db: DatabaseSync): void {
  const userCount = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
  if (userCount > 0) return;

  const insertUser = db.prepare(
    `INSERT INTO users (email, password_hash, full_name, role, phone, address) VALUES (?, ?, ?, ?, ?, ?)`
  );

  const adminId = Number(
    insertUser.run(
      'admin@educonnect.edu',
      hashPassword('Admin@2026!'),
      'Dr. Salman Qureshi',
      'admin',
      '+92-300-8451200',
      '14 Clifton Block 5, Karachi'
    ).lastInsertRowid
  );

  const teacher1Id = Number(
    insertUser.run(
      'teacher@educonnect.edu',
      hashPassword('Teacher@2026!'),
      'Dr. Ayesha Khan',
      'teacher',
      '+92-321-4490123',
      '42 Gulberg III, Lahore'
    ).lastInsertRowid
  );

  const teacher2Id = Number(
    insertUser.run(
      'bilal.ahmed@educonnect.edu',
      hashPassword('Teacher@2026!'),
      'Mr. Bilal Ahmed',
      'teacher',
      '+92-333-9182734',
      '19 F-8/3, Islamabad'
    ).lastInsertRowid
  );

  const accountantId = Number(
    insertUser.run(
      'accountant@educonnect.edu',
      hashPassword('Account@2026!'),
      'Mr. Tariq Mahmood',
      'accountant',
      '+92-301-7765432',
      '88 DHA Phase 6, Lahore'
    ).lastInsertRowid
  );

  const parent1Id = Number(
    insertUser.run(
      'parent@educonnect.edu',
      hashPassword('Parent@2026!'),
      'Mrs. Nadia Siddiqui',
      'parent',
      '+92-302-5541980',
      '27 Model Town Link Road, Lahore'
    ).lastInsertRowid
  );

  const parent2Id = Number(
    insertUser.run(
      'kamran.ali@educonnect.edu',
      hashPassword('Parent@2026!'),
      'Mr. Kamran Ali',
      'parent',
      '+92-345-6120987',
      '11 Bahria Town Phase 4, Rawalpindi'
    ).lastInsertRowid
  );

  const student1UserId = Number(
    insertUser.run(
      'student@educonnect.edu',
      hashPassword('Student@2026!'),
      'Zayan Siddiqui',
      'student',
      '+92-302-5541981',
      '27 Model Town Link Road, Lahore'
    ).lastInsertRowid
  );

  const student2UserId = Number(
    insertUser.run(
      'hira.siddiqui@educonnect.edu',
      hashPassword('Student@2026!'),
      'Hira Siddiqui',
      'student',
      '+92-302-5541982',
      '27 Model Town Link Road, Lahore'
    ).lastInsertRowid
  );

  const insertClass = db.prepare(
    `INSERT INTO classes (name, grade_level, section, room_number, academic_year) VALUES (?, ?, ?, ?, '2026-2027')`
  );
  const class6A = Number(insertClass.run('Grade 6 - Section A', 'Grade 6', 'A', 'Room 104').lastInsertRowid);
  const class9A = Number(insertClass.run('Grade 9 - Section A', 'Grade 9', 'A', 'Room 201').lastInsertRowid);
  const class9B = Number(insertClass.run('Grade 9 - Section B', 'Grade 9', 'B', 'Room 202').lastInsertRowid);
  const class10A = Number(insertClass.run('Grade 10 - Section A', 'Grade 10', 'A', 'Room 301').lastInsertRowid);

  const insertSubject = db.prepare(
    `INSERT INTO subjects (code, name, department, max_marks) VALUES (?, ?, ?, ?)`
  );
  const subjMath = Number(insertSubject.run('MATH-101', 'Mathematics', 'STEM', 100).lastInsertRowid);
  const subjPhys = Number(insertSubject.run('PHYS-102', 'Physics', 'Science', 100).lastInsertRowid);
  const subjCs = Number(insertSubject.run('CS-103', 'Computer Science', 'Computing', 100).lastInsertRowid);
  const subjEng = Number(insertSubject.run('ENG-104', 'English Literature', 'Humanities', 100).lastInsertRowid);
  const subjChem = Number(insertSubject.run('CHEM-105', 'Chemistry', 'Science', 100).lastInsertRowid);

  const insertStudent = db.prepare(
    `INSERT INTO students (
      user_id, roll_number, full_name, date_of_birth, gender, class_id, section,
      parent_user_id, guardian_name, guardian_phone, guardian_email, address, admission_date, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`
  );

  const stZayan = Number(
    insertStudent.run(
      student1UserId, 'EC-9A-01', 'Zayan Siddiqui', '2011-05-14', 'Male', class9A, 'A',
      parent1Id, 'Mrs. Nadia Siddiqui', '+92-302-5541980', 'parent@educonnect.edu',
      '27 Model Town Link Road, Lahore', '2024-08-15'
    ).lastInsertRowid
  );
  const stHira = Number(
    insertStudent.run(
      student2UserId, 'EC-6A-04', 'Hira Siddiqui', '2014-09-22', 'Female', class6A, 'A',
      parent1Id, 'Mrs. Nadia Siddiqui', '+92-302-5541980', 'parent@educonnect.edu',
      '27 Model Town Link Road, Lahore', '2025-04-01'
    ).lastInsertRowid
  );
  const stHamza = Number(
    insertStudent.run(
      null, 'EC-9A-02', 'Hamza Ali', '2011-02-19', 'Male', class9A, 'A',
      parent2Id, 'Mr. Kamran Ali', '+92-345-6120987', 'kamran.ali@educonnect.edu',
      '11 Bahria Town Phase 4, Rawalpindi', '2024-08-15'
    ).lastInsertRowid
  );
  const stAmina = Number(
    insertStudent.run(
      null, 'EC-9A-03', 'Amina Tariq', '2011-07-08', 'Female', class9A, 'A',
      parent2Id, 'Mr. Kamran Ali', '+92-345-6120987', 'kamran.ali@educonnect.edu',
      '11 Bahria Town Phase 4, Rawalpindi', '2024-08-20'
    ).lastInsertRowid
  );
  const stOmar = Number(
    insertStudent.run(
      null, 'EC-9B-01', 'Omar Farooq', '2011-11-30', 'Male', class9B, 'B',
      null, 'Mrs. Saima Farooq', '+92-322-8871234', 'saima.farooq@example.com',
      '55 Johar Town, Lahore', '2024-09-01'
    ).lastInsertRowid
  );
  const stSana = Number(
    insertStudent.run(
      null, 'EC-10A-01', 'Sana Raza', '2010-03-11', 'Female', class10A, 'A',
      null, 'Mr. Asif Raza', '+92-300-4112299', 'asif.raza@example.com',
      '98 Cavalry Ground, Lahore', '2023-08-10'
    ).lastInsertRowid
  );

  const insertAssignment = db.prepare(
    `INSERT INTO teacher_assignments (teacher_user_id, class_id, subject_id, is_class_teacher) VALUES (?, ?, ?, ?)`
  );
  insertAssignment.run(teacher1Id, class9A, subjMath, 1);
  insertAssignment.run(teacher1Id, class9A, subjPhys, 0);
  insertAssignment.run(teacher1Id, class10A, subjPhys, 1);
  insertAssignment.run(teacher2Id, class9A, subjCs, 0);
  insertAssignment.run(teacher2Id, class9B, subjCs, 1);
  insertAssignment.run(teacher2Id, class6A, subjMath, 1);

  const insertTimetable = db.prepare(
    `INSERT INTO timetables (class_id, subject_id, teacher_user_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertTimetable.run(class9A, subjMath, teacher1Id, 'Monday', '08:30', '09:20', 'Room 201');
  insertTimetable.run(class9A, subjPhys, teacher1Id, 'Monday', '09:30', '10:20', 'Physics Lab');
  insertTimetable.run(class9A, subjCs, teacher2Id, 'Tuesday', '10:40', '11:30', 'CS Lab 1');
  insertTimetable.run(class9A, subjMath, teacher1Id, 'Wednesday', '08:30', '09:20', 'Room 201');
  insertTimetable.run(class9A, subjEng, teacher1Id, 'Thursday', '11:40', '12:30', 'Room 201');
  insertTimetable.run(class9A, subjChem, teacher2Id, 'Friday', '09:30', '10:20', 'Chem Lab');
  insertTimetable.run(class6A, subjMath, teacher2Id, 'Monday', '08:30', '09:20', 'Room 104');
  insertTimetable.run(class10A, subjPhys, teacher1Id, 'Tuesday', '08:30', '09:20', 'Room 301');

  const insertHomework = db.prepare(
    `INSERT INTO homework (class_id, subject_id, teacher_user_id, title, description, due_date, attachment_name) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const hw1 = Number(
    insertHomework.run(
      class9A, subjMath, teacher1Id,
      'Quadratic Equations Problem Set #4',
      'Solve exercises 4.2 questions 1 to 12 showing full factorization and discriminant verification steps.',
      '2026-12-10', 'Worksheet_Quadratics_4.pdf'
    ).lastInsertRowid
  );
  insertHomework.run(
    class9A, subjCs, teacher2Id,
    'Binary Search & Complexity Lab',
    'Implement recursive binary search and document best, average, and worst-case Big-O runtime.',
    '2026-12-12', null
  );
  insertHomework.run(
    class6A, subjMath, teacher2Id,
    'Fractions & Ratios Practice',
    'Complete chapter 5 review questions 1-10 in your neat notebook.',
    '2026-12-09', null
  );

  db.prepare(
    `INSERT INTO homework_submissions (homework_id, student_id, submission_text, status) VALUES (?, ?, ?, 'Submitted')`
  ).run(hw1, stZayan, 'Completed all 12 quadratic problems and verified roots via discriminant.');

  const insertAdmission = db.prepare(
    `INSERT INTO admissions (
      application_number, parent_user_id, parent_name, parent_email, parent_phone,
      parent_phone_verified, address, child_name, child_dob, child_gender,
      applying_grade, previous_school, medical_notes, status, admin_remarks
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertAdmission.run(
    'ADM-2026-1042', parent1Id, 'Mrs. Nadia Siddiqui', 'parent@educonnect.edu', '+92-302-5541980',
    1, '27 Model Town Link Road, Lahore', 'Rayyan Siddiqui', '2017-06-18', 'Male',
    'Grade 4', 'Beaconhouse Primary', 'Mild seasonal pollen allergy', 'Under Verification',
    'Birth certificate verified; scheduling entrance assessment.'
  );
  insertAdmission.run(
    'ADM-2026-1039', parent2Id, 'Mr. Kamran Ali', 'kamran.ali@educonnect.edu', '+92-345-6120987',
    1, '11 Bahria Town Phase 4, Rawalpindi', 'Zoya Ali', '2015-01-12', 'Female',
    'Grade 6', 'Roots Millennium', 'None', 'Approved',
    'Approved for Grade 6-A intake.'
  );

  // Seed 6 days of attendance for Grade 9-A & Grade 6-A
  const dates = ['2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
  const insertAtt = db.prepare(
    `INSERT INTO attendance (student_id, class_id, attendance_date, status, remarks, marked_by) VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertAttAudit = db.prepare(
    `INSERT INTO attendance_audit_logs (attendance_id, student_id, attendance_date, previous_status, new_status, changed_by, change_reason) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  dates.forEach((d, idx) => {
    const zStatus = idx === 2 ? 'Late' : 'Present';
    const attZ = Number(insertAtt.run(stZayan, class9A, d, zStatus, idx === 2 ? 'Arrived 10 mins after bell' : '', teacher1Id).lastInsertRowid);
    if (idx === 2) {
      insertAttAudit.run(attZ, stZayan, d, 'Absent', 'Late', teacher1Id, 'Updated upon gate pass arrival');
    }
    insertAtt.run(stHamza, class9A, d, idx === 4 ? 'Absent' : 'Present', idx === 4 ? 'Family travel' : '', teacher1Id);
    insertAtt.run(stAmina, class9A, d, 'Present', '', teacher1Id);
    insertAtt.run(stHira, class6A, d, idx === 1 ? 'Excused' : 'Present', idx === 1 ? 'Medical appointment' : '', teacher2Id);
    insertAtt.run(stOmar, class9B, d, 'Present', '', teacher2Id);
    insertAtt.run(stSana, class10A, d, 'Present', '', teacher1Id);
  });

  // Seed Fee Challans
  const insertChallan = db.prepare(
    `INSERT INTO fee_challans (
      challan_number, student_id, billing_month, due_date, tuition_fee, lab_fee,
      transport_fee, discount_amount, late_fee, total_amount, status, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const ch1 = Number(
    insertChallan.run(
      'CH-202611-001', stZayan, 'November 2026', '2026-11-10', 18500, 1500, 3000, 1000, 0, 22000,
      'Paid', 'Sibling discount PKR 1,000 applied', accountantId
    ).lastInsertRowid
  );
  const ch2 = Number(
    insertChallan.run(
      'CH-202612-001', stZayan, 'December 2026', '2026-12-15', 18500, 1500, 3000, 1000, 0, 22000,
      'Pending', 'Monthly tuition & STEM lab fee', accountantId
    ).lastInsertRowid
  );
  const ch3 = Number(
    insertChallan.run(
      'CH-202612-002', stHira, 'December 2026', '2026-12-15', 15000, 1000, 3000, 1500, 0, 17500,
      'Under Review', 'Receipt submitted via Easypaisa awaiting verification', accountantId
    ).lastInsertRowid
  );
  insertChallan.run(
    'CH-202611-002', stHamza, 'November 2026', '2026-11-10', 18500, 1500, 0, 0, 1000, 21000,
    'Overdue', 'Late fee PKR 1,000 added after due date', accountantId
  );
  insertChallan.run(
    'CH-202612-003', stSana, 'December 2026', '2026-12-15', 20000, 2000, 3500, 0, 0, 25500,
    'Paid', 'Annual top-scholar fee settled', accountantId
  );

  // Verified submission for ch1, Under Review submission for ch3
  db.prepare(
    `INSERT INTO fee_submissions (
      challan_id, submitted_by, payment_channel, transaction_ref, paid_amount,
      receipt_file_name, receipt_storage_path, submission_notes, status, verified_by, verified_at
    ) VALUES (?, ?, 'HBL Bank', 'HBL-TXN-8849201', 22000, 'hbl_nov_receipt.pdf', 'seed/hbl_nov_receipt.pdf', 'Paid via HBL Mobile App', 'Verified', ?, datetime('now', '-20 days'))`
  ).run(ch1, parent1Id, accountantId);

  db.prepare(
    `INSERT INTO fee_submissions (
      challan_id, submitted_by, payment_channel, transaction_ref, paid_amount,
      receipt_file_name, receipt_storage_path, submission_notes, status
    ) VALUES (?, ?, 'Easypaisa', 'EP-992847102', 17500, 'easypaisa_dec_hira.png', 'seed/easypaisa_dec_hira.png', 'Transferred from Mrs. Nadia Easypaisa wallet', 'Under Review')`
  ).run(ch3, parent1Id);

  void ch2;

  // Grading Rules
  const insertRule = db.prepare(
    `INSERT INTO grading_rules (grade_label, min_percentage, max_percentage, gpa_points, remarks, sort_order) VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertRule.run('A+', 90, 100, 4.0, 'Distinction', 1);
  insertRule.run('A', 80, 89.99, 3.7, 'Excellent', 2);
  insertRule.run('B+', 70, 79.99, 3.3, 'Very Good', 3);
  insertRule.run('B', 60, 69.99, 3.0, 'Good', 4);
  insertRule.run('C', 50, 59.99, 2.0, 'Satisfactory', 5);
  insertRule.run('F', 0, 49.99, 0.0, 'Needs Improvement', 6);

  // Assessments & Marks
  const insertAssessment = db.prepare(
    `INSERT INTO assessments (class_id, subject_id, teacher_user_id, title, assessment_type, assessment_date, max_marks, is_published) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const asMath = Number(insertAssessment.run(class9A, subjMath, teacher1Id, 'Midterm Algebra & Geometry', 'Midterm', '2026-11-18', 100, 1).lastInsertRowid);
  const asPhys = Number(insertAssessment.run(class9A, subjPhys, teacher1Id, 'Kinematics Unit Test', 'Test', '2026-11-24', 50, 1).lastInsertRowid);
  const asCs = Number(insertAssessment.run(class9A, subjCs, teacher2Id, 'Algorithms & Logic Quiz', 'Quiz', '2026-11-29', 30, 1).lastInsertRowid);
  const asHiraMath = Number(insertAssessment.run(class6A, subjMath, teacher2Id, 'Fractions Monthly Test', 'Test', '2026-11-25', 50, 1).lastInsertRowid);

  const insertMark = db.prepare(
    `INSERT INTO assessment_marks (assessment_id, student_id, marks_obtained, percentage, grade_label, teacher_remarks) VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertMark.run(asMath, stZayan, 92, 92, 'A+', 'Strong analytical geometry solutions.');
  insertMark.run(asMath, stHamza, 78, 78, 'B+', 'Good effort; review quadratic identities.');
  insertMark.run(asMath, stAmina, 86, 86, 'A', 'Consistent step-by-step accuracy.');

  insertMark.run(asPhys, stZayan, 44, 88, 'A', 'Clear vector diagrams.');
  insertMark.run(asPhys, stHamza, 36, 72, 'B+', 'Check unit conversions.');
  insertMark.run(asPhys, stAmina, 46, 92, 'A+', 'Outstanding lab calculations.');

  insertMark.run(asCs, stZayan, 28, 93.33, 'A+', 'Clean pseudocode and edge-case handling.');
  insertMark.run(asCs, stHamza, 23, 76.67, 'B+', 'Solid grasp of loops.');
  insertMark.run(asCs, stAmina, 25, 83.33, 'A', 'Well-structured logic.');

  insertMark.run(asHiraMath, stHira, 45, 90, 'A+', 'Excellent precision in fraction operations.');

  // Announcements
  const insertAnnouncement = db.prepare(
    `INSERT INTO announcements (title, body, scope, target_class_id, priority, author_user_id, published_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertAnnouncement.run(
    'Winter Term Parent-Teacher Conference Schedule',
    'Parent-Teacher Conferences will take place on Saturday, December 19, 2026 from 9:00 AM to 2:00 PM across all academic blocks. Please book your slot via your child’s class advisor.',
    'school', null, 'High', adminId, '2026-12-01T09:00:00Z'
  );
  insertAnnouncement.run(
    'December Monthly Fee Challan Deadline Notice',
    'December 2026 fee challans are due by December 15, 2026. Parents paying via JazzCash, Easypaisa, or HBL Bank Transfer must upload their receipt and transaction reference for Accountant verification.',
    'school', null, 'Normal', adminId, '2026-12-02T10:30:00Z'
  );
  insertAnnouncement.run(
    'Grade 9-A Physics Practical Lab Preparation',
    'Please bring your lab manual and scientific calculator for Monday’s vernier caliper and pendulum timing session in the Physics Lab.',
    'class', class9A, 'Normal', teacher1Id, '2026-12-03T14:15:00Z'
  );

  // Initial Integration Event Logs (honestly marked not_configured until N8N_WEBHOOK_URL is set)
  db.prepare(
    `INSERT INTO integration_events (
      event_id, event_key, event_type, recipient_role, recipient_name,
      recipient_email, recipient_phone, channel, payload_json, whatsapp_template,
      delivery_status, attempts, last_error, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'n8n', ?, ?, 'not_configured', 0, ?, ?)`
  ).run(
    'evt_seed_001',
    'seed:absence:stHamza:2026-12-03',
    'student_absent',
    'parent',
    'Mr. Kamran Ali',
    'kamran.ali@educonnect.edu',
    '+92-345-6120987',
    JSON.stringify({
      event_id: 'evt_seed_001',
      event_type: 'student_absent',
      student: 'Hamza Ali',
      class: 'Grade 9 - Section A',
      date: '2026-12-03',
    }),
    'educonnect_absence_alert',
    'N8N_WEBHOOK_URL is not configured. Event logged in queue without external delivery.',
    '2026-12-03T09:05:00Z'
  );
}
