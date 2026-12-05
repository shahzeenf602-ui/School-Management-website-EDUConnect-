import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Download, Megaphone, RefreshCw, Webhook } from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../lib/api.ts';
import type { AnnouncementItem, IntegrationEvent, MetaData, User } from '../types.ts';
import { StatusLabel } from './StatusText.tsx';

interface AnnouncementsIntegrationsPanelProps {
  user: User;
  meta: MetaData;
  initialTab?: 'announcements' | 'integrations';
  onRefreshDashboard: () => void;
}

export function AnnouncementsIntegrationsPanel({
  user,
  meta,
  initialTab = 'announcements',
  onRefreshDashboard,
}: AnnouncementsIntegrationsPanelProps) {
  const canManageIntegrations = user.role === 'admin' || user.role === 'accountant';
  const [subTab, setSubTab] = useState<'announcements' | 'integrations'>(initialTab);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [events, setEvents] = useState<IntegrationEvent[]>([]);
  const [config, setConfig] = useState<{
    n8nConfigured: boolean;
    n8nWebhookHost: string | null;
    whatsappConfigured: boolean;
    emailConfigured: boolean;
  } | null>(null);

  const canPublish = user.role === 'admin' || user.role === 'teacher';
  const availableClasses =
    user.role === 'teacher' && meta.assignedClassIds
      ? meta.classes.filter((c) => meta.assignedClassIds!.includes(c.id))
      : meta.classes;

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [scope, setScope] = useState<'school' | 'class'>(user.role === 'admin' ? 'school' : 'class');
  const [targetClassId, setTargetClassId] = useState<number>(availableClasses[0]?.id || meta.classes[0]?.id || 1);
  const [priority, setPriority] = useState<'High' | 'Normal' | 'Low'>('Normal');

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  async function loadData() {
    try {
      const annRes = await apiFetch<{ announcements: AnnouncementItem[] }>('/api/announcements');
      setAnnouncements(annRes.announcements);

      if (canManageIntegrations) {
        const intRes = await apiFetch<{
          config: { n8nConfigured: boolean; n8nWebhookHost: string | null; whatsappConfigured: boolean; emailConfigured: boolean };
          events: IntegrationEvent[];
        }>('/api/integrations/status');
        setConfig(intRes.config);
        setEvents(intRes.events);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data.');
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handlePublishAnnouncement(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string; eventsCreated: number }>('/api/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title,
          body,
          scope,
          targetClassId: scope === 'class' ? targetClassId : null,
          priority,
        }),
      });
      setNotice(`${res.message} Queued ${res.eventsCreated} guardian notification event(s).`);
      setTitle('');
      setBody('');
      await loadData();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish announcement.');
    }
  }

  async function handleMarkRead(id: number) {
    await apiFetch(`/api/announcements/${id}/read`, { method: 'POST' });
    await loadData();
    onRefreshDashboard();
  }

  async function handleRetryEvent(eventId: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string }>(`/api/integrations/events/${eventId}/retry`, {
        method: 'POST',
      });
      setNotice(res.message);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed.');
      await loadData();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">
            {subTab === 'announcements' ? 'Announcements & Class Notices' : 'n8n, WhatsApp & Email Automation'}
          </h2>
          <p className="text-sm text-slate-600">
            {subTab === 'announcements'
              ? 'Official campus circulars and class-level notices with persistent read tracking.'
              : 'Live webhook queue, idempotent event logs, WhatsApp Business Cloud API templates, and exportable n8n workflows.'}
          </p>
        </div>

        {canManageIntegrations && (
          <div className="inline-flex p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('announcements')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${
                subTab === 'announcements' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
              }`}
            >
              Announcements
            </button>
            <button
              type="button"
              onClick={() => setSubTab('integrations')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${
                subTab === 'integrations' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
              }`}
            >
              n8n & WhatsApp Logs
            </button>
          </div>
        )}
      </div>

      {error && <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">{error}</div>}
      {notice && <div className="p-3.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-sm">{notice}</div>}

      {subTab === 'announcements' && (
        <div className="space-y-6">
          {canPublish && (
            <form onSubmit={handlePublishAnnouncement} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-base font-bold text-[#172554]">Publish Notice</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Notice Title *</label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Science Fair Registration Open"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as typeof priority)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Normal">Normal</option>
                    <option value="High">High Priority</option>
                    <option value="Low">Low</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Audience Scope</label>
                  <select
                    value={scope}
                    onChange={(e) => setScope(e.target.value as 'school' | 'class')}
                    disabled={user.role === 'teacher'}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    {user.role === 'admin' && <option value="school">School-Wide Announcement</option>}
                    <option value="class">Specific Class Notice</option>
                  </select>
                </div>
                {scope === 'class' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Target Class</label>
                    <select
                      value={targetClassId}
                      onChange={(e) => setTargetClassId(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {availableClasses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Message Body *</label>
                <textarea
                  rows={3}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white"
                >
                  Publish & Queue Alerts
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {announcements.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                No announcements published for your scope.
              </div>
            ) : (
              announcements.map((ann) => (
                <div
                  key={ann.id}
                  className={`bg-white border rounded-xl p-5 space-y-2 ${
                    ann.is_read ? 'border-slate-200' : 'border-[#0D9488]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Megaphone className="w-3.5 h-3.5 text-[#172554]" />
                      <span>{ann.scope === 'school' ? 'School-Wide' : ann.target_class_name}</span>
                      <span>·</span>
                      <span className={ann.priority === 'High' ? 'text-rose-700 font-semibold' : 'text-slate-600'}>
                        {ann.priority} Priority
                      </span>
                      <span>·</span>
                      <span>{new Date(ann.published_at).toLocaleDateString()}</span>
                    </div>
                    {ann.is_read ? (
                      <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                        <Check className="w-3.5 h-3.5 text-[#0D9488]" /> Read
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(ann.id)}
                        className="px-3 py-1 text-xs font-semibold rounded-md bg-teal-50 text-[#0D9488] hover:bg-teal-100 self-start sm:self-auto"
                      >
                        Mark as Read
                      </button>
                    )}
                  </div>
                  <h4 className="text-base font-bold text-[#172554]">{ann.title}</h4>
                  <p className="text-sm text-slate-700 leading-relaxed">{ann.body}</p>
                  <div className="text-xs text-slate-500 pt-1">
                    Published by {ann.author_name} ({ann.author_role})
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'integrations' && canManageIntegrations && (
        <div className="space-y-6">
          {/* Honest Integration Configuration Status */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <Webhook className="w-5 h-5 text-[#172554]" />
                <div>
                  <h3 className="text-base font-bold text-[#172554]">External Delivery Channels</h3>
                  <p className="text-xs text-slate-500">
                    EduConnect never fakes delivery confirmation. Events remain queued unless an external endpoint confirms HTTP 2xx.
                  </p>
                </div>
              </div>
              {user.role === 'admin' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadProtectedFile('/api/integrations/workflow/master', 'educonnect-master-notifications.json')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 text-[#172554] hover:bg-slate-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>n8n Master Workflow JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadProtectedFile(
                        '/api/integrations/workflow/fee-reminders',
                        'educonnect-whatsapp-fee-reminders.json'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 text-[#172554] hover:bg-slate-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>n8n Fee Reminder JSON</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
              <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="text-xs font-semibold text-slate-500 mb-1">n8n Webhook Endpoint</div>
                <div className="font-semibold text-[#172554]">
                  {config?.n8nConfigured ? `Live (${config.n8nWebhookHost})` : 'Not Configured'}
                </div>
                <div className="text-xs text-slate-500 mt-1">Env: N8N_WEBHOOK_URL & N8N_WEBHOOK_SECRET</div>
              </div>
              <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="text-xs font-semibold text-slate-500 mb-1">WhatsApp Business Cloud API</div>
                <div className="font-semibold text-[#172554]">
                  {config?.whatsappConfigured ? 'Credentials Present' : 'Routed via n8n / Unconfigured'}
                </div>
                <div className="text-xs text-slate-500 mt-1">Uses approved Meta template names</div>
              </div>
              <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="text-xs font-semibold text-slate-500 mb-1">SMTP Email Dispatch</div>
                <div className="font-semibold text-[#172554]">
                  {config?.emailConfigured ? 'Configured' : 'Routed via n8n / Unconfigured'}
                </div>
                <div className="text-xs text-slate-500 mt-1">Env: SMTP_HOST, SMTP_USER, SMTP_PASS</div>
              </div>
            </div>

            {!config?.n8nConfigured && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  External webhook delivery is currently inactive because <code className="font-mono">N8N_WEBHOOK_URL</code> is not set. All notification payloads are persisted with unique idempotent <code className="font-mono">event_id</code> keys below and can be retried once connected.
                </span>
              </div>
            )}
          </div>

          {/* Delivery Status Log Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-[#172554]">Idempotent Event & Delivery Log</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="py-3 px-4">Event ID</th>
                    <th className="py-3 px-4">Type & Template</th>
                    <th className="py-3 px-4">Recipient</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Detail / Error</th>
                    {user.role === 'admin' && <th className="py-3 px-4 text-right">Retry</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {events.map((ev) => (
                    <tr key={ev.event_id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-[#172554] whitespace-nowrap">{ev.event_id.slice(0, 18)}</td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{ev.event_type}</div>
                        <div className="font-mono text-[11px] text-slate-500">{ev.whatsapp_template}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{ev.recipient_name}</div>
                        <div className="text-slate-500">{ev.recipient_phone || ev.recipient_email}</div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={ev.delivery_status} />
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-xs">
                        {ev.last_error || (ev.last_http_status ? `HTTP ${ev.last_http_status}` : 'Delivered')}
                      </td>
                      {user.role === 'admin' && (
                        <td className="py-3 px-4 text-right">
                          {ev.delivery_status !== 'delivered' && (
                            <button
                              type="button"
                              onClick={() => handleRetryEvent(ev.event_id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 text-[#172554] hover:bg-slate-100"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Retry</span>
                            </button>
                          )}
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
    </div>
  );
}
