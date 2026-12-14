import React, { useState } from 'react';
import { Mail, MessageSquare, Save, Send } from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useAuth } from '../../context/AuthContext';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import type { NotificationTemplate } from '../../shared/types';

export default function VendorCampaignsPage() {
  const { apiFetch, can } = useAuth();
  const { vendor, campaigns, logs, templates, reload } = useVendorWorkspace();

  const [title, setTitle] = useState('');
  const [channel, setChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [targetTag, setTargetTag] = useState<'all' | 'VIP' | 'Repeat' | 'New'>('all');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState('');

  const [editingTpl, setEditingTpl] = useState<NotificationTemplate | null>(null);
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [logFilter, setLogFilter] = useState<'all' | 'whatsapp' | 'email'>('all');

  if (!vendor) return null;

  const waAdminOn = vendor.entitlements.whatsappAlerts;
  const emAdminOn = vendor.entitlements.emailAlerts;
  const selectedChannelAllowed = channel === 'whatsapp' ? waAdminOn : emAdminOn;
  const canCreateCampaign = can('offers', 'create');
  const canEditTemplates = can('offers', 'edit');

  const handleLaunchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    setSending(true);
    try {
      const data = await apiFetch<{ campaign: { sentCount: number; skippedCount: number } }>(
        '/api/vendor/campaigns',
        {
          method: 'POST',
          body: JSON.stringify({ title, channel, targetTag, subject, message }),
        }
      );
      setTitle('');
      setMessage('');
      setSubject('');
      setFeedback(
        `Campaign dispatched: ${data.campaign.sentCount} sent, ${data.campaign.skippedCount} skipped.`
      );
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTpl) return;
    await apiFetch(`/api/vendor/templates/${editingTpl.id}`, {
      method: 'PUT',
      body: JSON.stringify({ subject: tplSubject, body: tplBody }),
    });
    setEditingTpl(null);
    await reload();
  };

  const filteredLogs = logs.filter((l) => logFilter === 'all' || l.channel === logFilter);

  return (
    <VendorLayout moduleKey="campaigns" title="Campaigns (WhatsApp & Email)">
      <div className="space-y-6">
        {/* Channel Entitlement Cards */}
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl border border-slate-200 bg-white flex items-center justify-between">
            <div className="flex items-center gap-3">
              <MessageSquare className="w-5 h-5 text-slate-900" />
              <div>
                <p className="text-sm font-semibold text-slate-950">WhatsApp API Dispatcher</p>
                <p className="text-xs text-slate-500">
                  {!waAdminOn
                    ? 'Disabled by Admin (Contact Admin to Activate)'
                    : vendor.settings.vendorWhatsappEnabled
                      ? 'Active & delivering order alerts and promos'
                      : 'Paused by Restaurant in Settings'}
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-mono font-semibold ${
                waAdminOn && vendor.settings.vendorWhatsappEnabled
                  ? 'text-emerald-700'
                  : 'text-amber-700'
              }`}
            >
              {!waAdminOn ? 'ADMIN OFF' : vendor.settings.vendorWhatsappEnabled ? 'ACTIVE' : 'PAUSED'}
            </span>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-white flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Mail className="w-5 h-5 text-slate-900" />
              <div>
                <p className="text-sm font-semibold text-slate-950">Email Notification Service</p>
                <p className="text-xs text-slate-500">
                  {!emAdminOn
                    ? 'Disabled by Admin (Contact Admin to Activate)'
                    : vendor.settings.vendorEmailEnabled
                      ? 'Active & delivering confirmations and digital invoices'
                      : 'Paused by Restaurant in Settings'}
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-mono font-semibold ${
                emAdminOn && vendor.settings.vendorEmailEnabled
                  ? 'text-emerald-700'
                  : 'text-amber-700'
              }`}
            >
              {!emAdminOn ? 'ADMIN OFF' : vendor.settings.vendorEmailEnabled ? 'ACTIVE' : 'PAUSED'}
            </span>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* New Campaign Composer */}
          <form
            onSubmit={handleLaunchCampaign}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <h2 className="font-display text-base font-bold text-slate-950">
              Launch Targeted Broadcast
            </h2>

            {feedback && (
              <div className="p-3 rounded-lg bg-slate-900 text-white text-xs">{feedback}</div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Campaign Name</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Weekend Chef Tasting"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Channel</label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as 'whatsapp' | 'email')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="whatsapp">
                    WhatsApp {!waAdminOn ? '(Disabled by Admin)' : ''}
                  </option>
                  <option value="email">
                    Email {!emAdminOn ? '(Disabled by Admin)' : ''}
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Audience Segment</label>
                <select
                  value={targetTag}
                  onChange={(e) => setTargetTag(e.target.value as typeof targetTag)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="all">All CRM Guests</option>
                  <option value="VIP">VIP Guests</option>
                  <option value="Repeat">Repeat Diners</option>
                  <option value="New">New Guests</option>
                </select>
              </div>
            </div>

            {channel === 'email' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email Subject</label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={`New seasonal menu at ${vendor.settings.restaurantName}`}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Message (supports {'{{customerName}}'})
              </label>
              <textarea
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={`Hi {{customerName}}, show this message at ${vendor.settings.restaurantName} for a complimentary dessert!`}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            {!selectedChannelAllowed && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                Disabled by Admin (Contact Admin to Activate).
              </p>
            )}

            <button
              type="submit"
              disabled={sending || !selectedChannelAllowed || !canCreateCampaign}
              className="w-full py-2.5 rounded-lg text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ backgroundColor: vendor.settings.primaryColor }}
            >
              <Send className="w-4 h-4" />
              {sending ? 'Dispatching...' : 'Send Campaign'}
            </button>

            {campaigns.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <p className="text-xs font-semibold text-slate-700">Past Broadcasts</p>
                {campaigns.slice(0, 4).map((c) => (
                  <div key={c.id} className="text-xs flex items-center justify-between py-1">
                    <span className="truncate font-medium text-slate-800">{c.title}</span>
                    <span className="font-mono text-slate-500 shrink-0">
                      {c.channel.toUpperCase()} · {c.sentCount} sent
                    </span>
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* Configurable Templates + Live Notification Log Viewer */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-slate-950">
                Automated Message Templates
              </h2>
              <div className="divide-y divide-slate-100">
                {templates.map((tpl) => (
                  <div key={tpl.id} className="py-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {tpl.name}{' '}
                          <span className="font-mono text-xs text-slate-500 uppercase">
                            ({tpl.channel})
                          </span>
                        </p>
                      </div>
                      {canEditTemplates && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTpl(tpl);
                          setTplSubject(tpl.subject || '');
                          setTplBody(tpl.body);
                        }}
                        className="text-xs font-medium text-slate-700 hover:text-slate-950 underline cursor-pointer"
                      >
                        Edit Template
                      </button>
                      )}
                    </div>
                    {editingTpl?.id === tpl.id ? (
                      <form onSubmit={handleSaveTemplate} className="space-y-2 pt-1">
                        {tpl.channel === 'email' && (
                          <input
                            type="text"
                            value={tplSubject}
                            onChange={(e) => setTplSubject(e.target.value)}
                            className="w-full px-3 py-1.5 rounded border border-slate-300 text-xs"
                          />
                        )}
                        <textarea
                          rows={2}
                          value={tplBody}
                          onChange={(e) => setTplBody(e.target.value)}
                          className="w-full px-3 py-1.5 rounded border border-slate-300 text-xs font-mono"
                        />
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-medium cursor-pointer"
                          >
                            <Save className="w-3 h-3" />
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTpl(null)}
                            className="px-3 py-1.5 rounded border border-slate-300 text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <p className="text-xs text-slate-600 font-mono bg-slate-50 p-2.5 rounded-lg">
                        {tpl.body}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Interactive Notification Dispatch Log Viewer */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-slate-950">
                  Notification Dispatch Log ({filteredLogs.length})
                </h2>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['all', 'whatsapp', 'email'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setLogFilter(f)}
                      className={`px-2.5 py-1 text-xs font-medium rounded capitalize cursor-pointer ${
                        logFilter === f ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {filteredLogs.map((log) => (
                  <div key={log.id} className="p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 uppercase font-mono">
                        {log.channel} → {log.recipient}
                      </span>
                      <span
                        className={`font-mono font-semibold ${
                          log.status === 'sent' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {log.status === 'sent'
                          ? 'Delivered'
                          : log.status === 'skipped_admin_disabled'
                            ? 'Skipped (Admin Disabled)'
                            : 'Skipped (Vendor Paused)'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{log.messagePreview}</p>
                    <p className="text-[11px] text-slate-400 font-mono">
                      {log.templateName} · {new Date(log.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))}
                {filteredLogs.length === 0 && (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No notification logs recorded yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </VendorLayout>
  );
}
