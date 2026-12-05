/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  CalendarCheck2,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  UserCircle2,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { AcademicsDirectoryPanel } from './components/AcademicsDirectoryPanel.tsx';
import { AdmissionsPanel } from './components/AdmissionsPanel.tsx';
import { AnnouncementsIntegrationsPanel } from './components/AnnouncementsIntegrationsPanel.tsx';
import { AttendancePanel } from './components/AttendancePanel.tsx';
import { AuthPortal } from './components/AuthPortal.tsx';
import { FeesPanel } from './components/FeesPanel.tsx';
import { GradebookPanel } from './components/GradebookPanel.tsx';
import { OverviewDashboard } from './components/OverviewDashboard.tsx';
import { ProfilePanel } from './components/ProfilePanel.tsx';
import { apiFetch, setAuthToken } from './lib/api.ts';
import type { DashboardData, MetaData, User, UserRole } from './types.ts';

interface NavItem {
  id: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Dashboard', icon: LayoutDashboard, roles: ['parent', 'student', 'teacher', 'admin', 'accountant'] },
  { id: 'admissions', label: 'Admissions', icon: FileText, roles: ['parent', 'admin'] },
  { id: 'directory', label: 'Students & Faculty', icon: Users, roles: ['parent', 'student', 'teacher', 'admin'] },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck2, roles: ['parent', 'student', 'teacher', 'admin'] },
  { id: 'fees', label: 'Fee Management', icon: CreditCard, roles: ['parent', 'student', 'admin', 'accountant'] },
  { id: 'gradebook', label: 'Gradebook & PDF', icon: Award, roles: ['parent', 'student', 'teacher', 'admin'] },
  { id: 'announcements', label: 'Announcements', icon: Megaphone, roles: ['parent', 'student', 'teacher', 'admin', 'accountant'] },
  { id: 'integrations', label: 'n8n & WhatsApp', icon: Webhook, roles: ['admin', 'accountant'] },
  { id: 'profile', label: 'Profile', icon: UserCircle2, roles: ['parent', 'student', 'teacher', 'admin', 'accountant'] },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [meta, setMeta] = useState<MetaData | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [loadingDash, setLoadingDash] = useState(false);

  const loadWorkspaceData = useCallback(async () => {
    setLoadingDash(true);
    try {
      const [metaRes, dashRes] = await Promise.all([
        apiFetch<MetaData>('/api/meta'),
        apiFetch<DashboardData>('/api/dashboard'),
      ]);
      setMeta(metaRes);
      setDashboard(dashRes);
    } catch {
      // Handled gracefully by individual panels
    } finally {
      setLoadingDash(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      setActiveTab('overview');
      loadWorkspaceData();
    }
  }, [user, loadWorkspaceData]);

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    setMeta(null);
    setDashboard(null);
    setActiveTab('overview');
  }

  if (!user) {
    return <AuthPortal onAuthenticated={(u) => setUser(u)} />;
  }

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const activeNavObj = visibleNav.find((n) => n.id === activeTab) || visibleNav[0];

  return (
    <div className="min-h-screen bg-[#F1F5F9] flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Navy Sidebar Navigation */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-64 bg-[#172554] text-white flex flex-col justify-between shrink-0 transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div>
          <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img
                src="/src/assets/images/educonnect_crest_1796443680766.jpg"
                alt="EduConnect Crest"
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-lg object-cover bg-white"
              />
              <span className="text-lg font-bold tracking-tight whitespace-nowrap">EduConnect</span>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden text-slate-300 hover:text-white"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#0D9488] text-white'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'announcements' && dashboard && dashboard.unreadAnnouncements > 0 && (
                    <span className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#A78BFA] text-[#172554]">
                      {dashboard.unreadAnnouncements}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="px-2">
            <div className="text-sm font-semibold text-white truncate">{user.full_name}</div>
            <div className="text-xs text-slate-300 truncate">
              {user.role.charAt(0).toUpperCase() + user.role.slice(1)} · {user.email}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg bg-white/10 hover:bg-white/15 text-white transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb + Role Context + 1 Primary Action */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 hidden sm:inline">EduConnect</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-bold text-[#172554] truncate">{activeNavObj.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap">
              {user.role.charAt(0).toUpperCase() + user.role.slice(1)} Portal
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 text-[#172554] hover:bg-slate-50 whitespace-nowrap"
            >
              Account Settings
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewDashboard
              user={user}
              data={dashboard}
              loading={loadingDash}
              onNavigate={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'admissions' && meta && (
            <AdmissionsPanel user={user} meta={meta} onRefreshDashboard={loadWorkspaceData} />
          )}

          {activeTab === 'directory' && meta && (
            <AcademicsDirectoryPanel user={user} meta={meta} onRefreshMeta={loadWorkspaceData} />
          )}

          {activeTab === 'attendance' && meta && (
            <AttendancePanel user={user} meta={meta} onRefreshDashboard={loadWorkspaceData} />
          )}

          {activeTab === 'fees' && meta && (
            <FeesPanel user={user} meta={meta} onRefreshDashboard={loadWorkspaceData} />
          )}

          {activeTab === 'gradebook' && meta && (
            <GradebookPanel user={user} meta={meta} onRefreshDashboard={loadWorkspaceData} />
          )}

          {(activeTab === 'announcements' || activeTab === 'integrations') && meta && (
            <AnnouncementsIntegrationsPanel
              user={user}
              meta={meta}
              initialTab={activeTab === 'integrations' ? 'integrations' : 'announcements'}
              onRefreshDashboard={loadWorkspaceData}
            />
          )}

          {activeTab === 'profile' && (
            <ProfilePanel user={user} onUserUpdated={(updated) => setUser(updated)} />
          )}
        </main>
      </div>
    </div>
  );
}
