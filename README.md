# EduConnect – Smart School Management System

A modern school management and parent communication platform built to connect parents, students, teachers and school administration.

## 🌐 Live Website

**[Visit EduConnect](https://educonnect-pro-1.ai.studio)**

## Features
- Parent and student portals
- Online admission applications
- Attendance management
- Fee management
- Academic results and reports
- Teacher and admin dashboards
- Announcements and notifications

## Technology
- Python
- Streamlit (if used in this version)
- Database and API integrations

## Developer
Developed as an independent school management system project.
# EduConnect School Management System

A complete, multi-role school management platform connecting **Parents, Students, Teachers, Administrators, and Accountants** with persistent database storage, role-based access control, admissions, attendance auditing, verified fee challans, academic gradebooks, PDF generation, and n8n / WhatsApp Business Cloud API automation.

> **Runtime Note:** This repository runs on **Node.js (v22+) + Express + TypeScript + React 19 + Tailwind CSS + Recharts + jsPDF**, using Node's built-in persistent SQLite database (`data/educonnect.db`) for zero-config local execution alongside a full PostgreSQL relational schema (`database/schema.postgres.sql`) for Postgres deployments.

---

## Core Modules & Safeguards

- **Authentication & RBAC (`server/auth.ts`)**
  - Salted `crypto.scryptSync` password hashing with timing-safe verification.
  - Password strength validation (8+ chars, upper, lower, number, special char).
  - HMAC-SHA256 signed `Authorization: Bearer` tokens stored in client memory.
  - Strict server-side ownership checks: Parents only see their linked children; Students only see their own records; Teachers only manage assigned classes/subjects.
- **Parent Portal & Admissions (`src/components/AdmissionsPanel.tsx`)**
  - Collects parent contact details (with verification), residential address, child demographics, medical notes, and validated document uploads (`PDF/PNG/JPEG`, magic-byte verified, 5 MB cap).
  - Generates unique `ADM-2026-XXXX` application numbers and allows Admins to verify, approve (auto-enrolling into a class), or reject applications.
- **Students, Teachers, Timetables & Homework (`src/components/AcademicsDirectoryPanel.tsx`)**
  - Searchable student directory, parent-guardian linking, teacher class/subject allocations, weekly class schedules, and homework assignments with student submissions.
- **Attendance & Audit Trail (`src/components/AttendancePanel.tsx`)**
  - Prevents duplicate `(student_id, attendance_date)` entries, logs every edit in `attendance_audit_logs`, and triggers `student_absent` guardian alerts.
- **Fee Management & Verification (`src/components/FeesPanel.tsx`)**
  - Single and bulk monthly challan issuance with tuition, lab, transport, discounts, and late fees.
  - Parent payment instructions for **JazzCash, Easypaisa, HBL Bank, and Meezan / IBFT**.
  - Receipt uploads transition challans to `Under Review` only—never auto-paid. Accountants/Admins verify (`Paid`) or reject (`Rejected` with reason), unlocking downloadable **PDF Fee Receipts**.
- **Academic Gradebook & Report Cards (`src/components/GradebookPanel.tsx`)**
  - Configurable institutional grading rules, teacher assessment creation & marks entry, publish/draft toggle, subject charts, and downloadable **PDF Report Cards**.
- **n8n, WhatsApp & Email Automation (`server/integrations.ts`, `/n8n/*.json`)**
  - Idempotent `event_id` and `event_key` deduplication, HMAC-SHA256 webhook signatures, bounded 3-attempt retry logic, and honest delivery logs (`not_configured` when `N8N_WEBHOOK_URL` is unset).

---

## Demo Accounts (All 5 Roles)

| Role | Email | Password | Scope |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@educonnect.edu` | `Admin@2026!` | Full campus control |
| **Teacher** | `teacher@educonnect.edu` | `Teacher@2026!` | Grade 9-A & 10-A |
| **Accountant** | `accountant@educonnect.edu` | `Account@2026!` | Challans & payment verification |
| **Parent** | `parent@educonnect.edu` | `Parent@2026!` | Guardian of Zayan (9-A) & Hira (6-A) |
| **Student** | `student@educonnect.edu` | `Student@2026!` | Zayan Siddiqui (EC-9A-01) |

---

## Local Setup & Environment Variables

1. Copy `.env.example` to `.env` and fill in optional integration keys:
   - `N8N_WEBHOOK_URL` & `N8N_WEBHOOK_SECRET`
   - `WHATSAPP_CLOUD_API_TOKEN` & `WHATSAPP_PHONE_NUMBER_ID`
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
2. Install dependencies & start development server on port `3000`:
   ```bash
   npm install
   npm run dev
   ```
3. Build & run production server:
   ```bash
   npm run build
   npm start
   ```

## n8n Workflow Import

Import `/n8n/educonnect-master-notifications.json` and `/n8n/educonnect-whatsapp-fee-reminders.json` into your n8n instance, configure Header Auth matching `N8N_WEBHOOK_SECRET`, and set your approved Meta WhatsApp Business Cloud API templates (`educonnect_absence_alert`, `educonnect_fee_challan_issued`, `educonnect_fee_overdue`, `educonnect_payment_verified`, `educonnect_admission_received`, `educonnect_admission_approved`, `educonnect_announcement`).
