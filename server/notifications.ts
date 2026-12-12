import type { NotificationLog, Vendor } from '../src/shared/types.js';
import { addNotificationLog, listNotificationTemplates } from './store.js';
import { broadcastEvent } from './realtime.js';

interface DispatchParams {
  vendor: Vendor;
  channel: 'whatsapp' | 'email';
  recipient?: string;
  templateKey: 'order_confirmation' | 'status_update' | 'digital_invoice' | 'promo_campaign';
  variables: Record<string, string>;
  orderId?: string;
  campaignId?: string;
  customMessage?: string;
  customSubject?: string;
}

function interpolateTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => vars[key] ?? '');
}

export async function dispatchVendorNotification(params: DispatchParams): Promise<NotificationLog | null> {
  const { vendor, channel, recipient, templateKey, variables, orderId, campaignId, customMessage, customSubject } = params;

  if (!recipient || recipient.trim().length === 0) {
    return null;
  }

  const adminAllowed =
    channel === 'whatsapp' ? vendor.entitlements.whatsappAlerts : vendor.entitlements.emailAlerts;
  const vendorEnabled =
    channel === 'whatsapp'
      ? vendor.settings.vendorWhatsappEnabled
      : vendor.settings.vendorEmailEnabled;

  const templates = await listNotificationTemplates(vendor.id);
  const tpl = templates.find((t) => t.channel === channel && t.key === templateKey);
  const templateName = tpl?.name || (templateKey === 'promo_campaign' ? 'Promo Campaign' : 'Order Notification');

  const rawBody =
    customMessage ||
    tpl?.body ||
    `Update from ${vendor.settings.restaurantName}: Order {{orderNumber}} — {{statusLabel}}`;
  const renderedMessage = interpolateTemplate(rawBody, variables);
  const renderedSubject =
    channel === 'email'
      ? interpolateTemplate(customSubject || tpl?.subject || `${vendor.settings.restaurantName} Update`, variables)
      : undefined;

  // Strictly skip sending when Super Admin disabled the channel
  if (!adminAllowed) {
    const skippedLog: NotificationLog = {
      id: `nlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      vendorId: vendor.id,
      orderId,
      campaignId,
      channel,
      recipient: recipient.trim(),
      subject: renderedSubject,
      templateName,
      messagePreview: renderedMessage,
      status: 'skipped_admin_disabled',
      reason: 'Channel disabled by Super Admin entitlement',
      createdAt: new Date().toISOString(),
    };
    await addNotificationLog(skippedLog);
    broadcastEvent(
      { type: 'notification:logged', vendorId: vendor.id, payload: skippedLog },
      [`vendor:${vendor.id}`]
    );
    return skippedLog;
  }

  // Strictly skip sending when Vendor paused the channel
  if (!vendorEnabled) {
    const skippedLog: NotificationLog = {
      id: `nlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      vendorId: vendor.id,
      orderId,
      campaignId,
      channel,
      recipient: recipient.trim(),
      subject: renderedSubject,
      templateName,
      messagePreview: renderedMessage,
      status: 'skipped_vendor_disabled',
      reason: 'Channel paused in Vendor Settings',
      createdAt: new Date().toISOString(),
    };
    await addNotificationLog(skippedLog);
    broadcastEvent(
      { type: 'notification:logged', vendorId: vendor.id, payload: skippedLog },
      [`vendor:${vendor.id}`]
    );
    return skippedLog;
  }

  // Both Super Admin and Vendor toggles are ON -> Dispatch
  const sentLog: NotificationLog = {
    id: `nlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    vendorId: vendor.id,
    orderId,
    campaignId,
    channel,
    recipient: recipient.trim(),
    subject: renderedSubject,
    templateName,
    messagePreview: renderedMessage,
    status: 'sent',
    createdAt: new Date().toISOString(),
  };

  await addNotificationLog(sentLog);
  broadcastEvent(
    { type: 'notification:logged', vendorId: vendor.id, payload: sentLog },
    [`vendor:${vendor.id}`]
  );
  return sentLog;
}
