import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Mail, Phone, ShieldCheck, User as UserIcon } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import type { User, UserRole } from '../types.ts';

interface AuthPortalProps {
  onAuthenticated: (user: User) => void;
}

const DEMO_ACCOUNTS: Array<{
  role: UserRole;
  label: string;
  email: string;
  password: string;
  scopeNote: string;
}> = [
  { role: 'admin', label: 'Admin', email: 'admin@educonnect.edu', password: 'Admin@2026!', scopeNote: 'Full campus control' },
  { role: 'teacher', label: 'Teacher', email: 'teacher@educonnect.edu', password: 'Teacher@2026!', scopeNote: 'Grade 9-A & 10-A' },
  { role: 'accountant', label: 'Accountant', email: 'accountant@educonnect.edu', password: 'Account@2026!', scopeNote: 'Challans & verification' },
  { role: 'parent', label: 'Parent', email: 'parent@educonnect.edu', password: 'Parent@2026!', scopeNote: 'Zayan & Hira guardian' },
  { role: 'student', label: 'Student', email: 'student@educonnect.edu', password: 'Student@2026!', scopeNote: 'Zayan Siddiqui (9-A)' },
];

function evaluatePassword(pw: string) {
  const checks = [
    { label: '8+ characters', ok: pw.length >= 8 },
    { label: 'Uppercase letter', ok: /[A-Z]/.test(pw) },
    { label: 'Lowercase letter', ok: /[a-z]/.test(pw) },
    { label: 'Number', ok: /[0-9]/.test(pw) },
    { label: 'Special character', ok: /[^A-Za-z0-9]/.test(pw) },
  ];
  const score = checks.filter((c) => c.ok).length;
  return { checks, score };
}

export function AuthPortal({ onAuthenticated }: AuthPortalProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('parent@educonnect.edu');
  const [password, setPassword] = useState('Parent@2026!');
  const [showPassword, setShowPassword] = useState(false);

  // Registration fields
  const [fullName, setFullName] = useState('');
  const [regRole, setRegRole] = useState<'parent' | 'student'>('parent');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  // Reset fields
  const [resetRequested, setResetRequested] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [localResetHint, setLocalResetHint] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const activePwStrength = evaluatePassword(mode === 'reset' ? newPassword : password);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          password,
          role: regRole,
          phone,
          address,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestReset(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string; localVerificationCode?: string }>('/api/auth/request-reset', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setResetRequested(true);
      setSuccess(res.message);
      setLocalResetHint(res.localVerificationCode || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request reset code.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmReset(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, code: resetCode, newPassword }),
      });
      setSuccess(res.message);
      setMode('login');
      setPassword('');
      setResetRequested(false);
      setLocalResetHint(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  }

  function applyDemo(demo: (typeof DEMO_ACCOUNTS)[number]) {
    setMode('login');
    setEmail(demo.email);
    setPassword(demo.password);
    setError(null);
    setSuccess(`Loaded ${demo.label} demo credentials (${demo.scopeNote}). Click Sign In to enter.`);
  }

  return (
    <div className="min-h-screen bg-[#F1F5F9] flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-10">
      <div className="max-w-6xl w-full mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-sm">
        {/* Left Institutional Showcase Panel */}
        <div className="lg:col-span-5 bg-[#172554] text-white flex flex-col justify-between relative overflow-hidden">
          <div className="p-8 relative z-10">
            <div className="flex items-center gap-3 mb-6">
              <img
                src="/src/assets/images/educonnect_crest_1796443680766.jpg"
                alt="EduConnect Academy Crest"
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-lg object-cover border border-white/20 bg-white"
              />
              <div>
                <h1 className="text-xl font-bold tracking-tight text-white">EduConnect</h1>
                <p className="text-xs text-slate-300">Unified School Management Platform</p>
              </div>
            </div>

            <h2 className="text-2xl sm:text-3xl font-bold leading-tight text-white mb-3 text-balance">
              Academic clarity for parents, faculty, and administration.
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed mb-6">
              Admissions, daily attendance registers, verified fee challans, assessment report cards, and automated parent notifications in one structured workspace.
            </p>

            <div className="rounded-lg overflow-hidden border border-white/15 mb-6 h-48 bg-slate-900">
              <img
                src="/src/assets/images/educonnect_campus_hero_1796443680505.jpg"
                alt="EduConnect Academy Campus Courtyard"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className="px-8 py-5 border-t border-white/10 bg-[#111c42] text-xs text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>Role-Based Access Control</span>
            <span aria-hidden="true">·</span>
            <span>Verified Fee Ledger</span>
            <span aria-hidden="true">·</span>
            <span>n8n & WhatsApp Ready</span>
          </div>
        </div>

        {/* Right Interactive Auth Workspace */}
        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between bg-white">
          <div>
            {/* Mode Switcher */}
            <div className="flex items-center justify-between gap-4 flex-wrap pb-6 border-b border-slate-200 mb-6">
              <div className="inline-flex p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setSuccess(null);
                  }}
                  className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'login' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setEmail('');
                    setPassword('');
                    setError(null);
                    setSuccess(null);
                  }}
                  className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'register' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('reset');
                    setError(null);
                    setSuccess(null);
                  }}
                  className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'reset' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Reset Password
                </button>
              </div>
              <span className="text-xs text-slate-500 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0D9488]" />
                <span>Salted Scrypt Auth</span>
              </span>
            </div>

            {error && (
              <div className="mb-4 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">
                {error}
              </div>
            )}
            {success && (
              <div className="mb-4 p-3.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-sm">
                {success}
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email Address</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@educonnect.edu"
                      className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488] focus:border-[#0D9488]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488] focus:border-[#0D9488]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#172554] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  {loading ? 'Verifying Credentials...' : 'Sign In to EduConnect'}
                </button>
              </form>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full Name</label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Mrs. Sana Mahmood"
                        className="w-full pl-10 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Account Role</label>
                    <select
                      value={regRole}
                      onChange={(e) => setRegRole(e.target.value as 'parent' | 'student')}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                    >
                      <option value="parent">Parent / Guardian</option>
                      <option value="student">Student</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email Address</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="guardian@example.com"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Contact Phone</label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+92-300-1234567"
                        className="w-full pl-10 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Residential Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, Block, City"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Create Strong Password</label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 8 chars, upper, lower, number, symbol"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                  />
                  <div className="mt-2 flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((step) => (
                      <div
                        key={step}
                        className={`h-1.5 flex-1 rounded-sm ${
                          activePwStrength.score >= step
                            ? activePwStrength.score >= 4
                              ? 'bg-[#0D9488]'
                              : 'bg-amber-500'
                            : 'bg-slate-200'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                    {activePwStrength.checks.map((c) => (
                      <span key={c.label} className={c.ok ? 'text-[#0D9488] font-medium' : 'text-slate-400'}>
                        {c.ok ? '✓' : '·'} {c.label}
                      </span>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  {loading ? 'Creating Account...' : 'Register Portal Account'}
                </button>
              </form>
            )}

            {mode === 'reset' && (
              <div className="space-y-4">
                {!resetRequested ? (
                  <form onSubmit={handleRequestReset} className="space-y-4">
                    <p className="text-sm text-slate-600">
                      Enter your registered email address to generate a time-limited 6-digit password reset code.
                    </p>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">Registered Email</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 px-4 bg-[#172554] hover:bg-[#1E3A8A] text-white text-sm font-semibold rounded-lg transition-colors"
                    >
                      {loading ? 'Issuing Reset Code...' : 'Request Password Reset Code'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleConfirmReset} className="space-y-4">
                    {localResetHint && (
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                        <span className="font-semibold">Local Verification Mode (SMTP not configured):</span> Use code{' '}
                        <span className="font-mono font-bold text-[#172554]">{localResetHint}</span>
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">6-Digit Verification Code</label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          value={resetCode}
                          onChange={(e) => setResetCode(e.target.value)}
                          placeholder="123456"
                          className="w-full pl-10 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">New Strong Password</label>
                      <input
                        type="password"
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 px-4 bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold rounded-lg transition-colors"
                    >
                      {loading ? 'Updating Password...' : 'Confirm Password Reset'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* Demo Role Switcher Strip */}
          <div className="mt-8 pt-6 border-t border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-semibold text-slate-700">Demo Accounts (All 5 Roles)</p>
              <span className="text-xs text-slate-500">Select a role to pre-fill credentials</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {DEMO_ACCOUNTS.map((demo) => {
                const isSelected = email.toLowerCase() === demo.email && mode === 'login';
                return (
                  <button
                    key={demo.role}
                    type="button"
                    onClick={() => applyDemo(demo)}
                    className={`px-3 py-2 text-left rounded-lg border transition-colors ${
                      isSelected
                        ? 'border-[#0D9488] bg-teal-50/70 text-[#172554]'
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{demo.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{demo.scopeNote}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
