import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export type IntegrationEventType =
  | 'parent_registered'
  | 'admission_submitted'
  | 'admission_approved'
  | 'admission_rejected'
  | 'fee_upcoming'
  | 'fee_overdue'
  | 'payment_verified'
  | 'student_absent'
  | 'announcement_published';

export interface EventDispatchInput {
  eventKey: string;
  eventType: IntegrationEventType;
  recipientRole: string;
  recipientName: string;
  recipientEmail: string;
  recipientPhone: string;
  whatsappTemplate: string;
  whatsappParams: string[];
  emailSubject: string;
  emailBody: string;
  metadata: Record<string, unknown>;
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return process.env.ALLOW_LOCAL_N8N === 'true';
    }
    return true;
  } catch {
    return false;
  }
}

export function getIntegrationStatusSummary() {
  const n8nUrl = process.env.N8N_WEBHOOK_URL?.trim() || '';
  const whatsappToken = process.env.WHATSAPP_CLOUD_API_TOKEN?.trim() || '';
  const whatsappPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  const smtpHost = process.env.SMTP_HOST?.trim() || '';

  return {
    n8nConfigured: Boolean(n8nUrl && isSafeWebhookUrl(n8nUrl)),
    n8nWebhookHost: n8nUrl ? (() => { try { return new URL(n8nUrl).host; } catch { return 'invalid'; } })() : null,
    whatsappConfigured: Boolean(whatsappToken && whatsappPhoneId),
    emailConfigured: Boolean(smtpHost && process.env.SMTP_USER),
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function dispatchIntegrationEvent(
  db: DatabaseSync,
  input: EventDispatchInput
): Promise<{
  eventId: string;
  duplicate: boolean;
  deliveryStatus: 'queued' | 'delivered' | 'failed' | 'not_configured';
  detail: string;
}> {
  const existing = db
    .prepare('SELECT event_id, delivery_status FROM integration_events WHERE event_key = ?')
    .get(input.eventKey) as { event_id: string; delivery_status: string } | undefined;

  if (existing) {
    return {
      eventId: existing.event_id,
      duplicate: true,
      deliveryStatus: existing.delivery_status as 'queued' | 'delivered' | 'failed' | 'not_configured',
      detail: 'Duplicate event prevented via idempotent event_key.',
    };
  }

  const eventId = `evt_${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();

  const payload = {
    event_id: eventId,
    event_key: input.eventKey,
    event_type: input.eventType,
    timestamp: createdAt,
    recipient: {
      role: input.recipientRole,
      name: input.recipientName,
      email: input.recipientEmail,
      phone: input.recipientPhone,
    },
    whatsapp: {
      template_name: input.whatsappTemplate,
      language: 'en_US',
      body_parameters: input.whatsappParams,
    },
    email: {
      subject: input.emailSubject,
      body: input.emailBody,
    },
    metadata: input.metadata,
  };

  const payloadJson = JSON.stringify(payload);
  db.prepare(
    `INSERT INTO integration_events (
      event_id, event_key, event_type, recipient_role, recipient_name,
      recipient_email, recipient_phone, channel, payload_json, whatsapp_template,
      delivery_status, attempts, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'n8n', ?, ?, 'queued', 0, ?)`
  ).run(
    eventId,
    input.eventKey,
    input.eventType,
    input.recipientRole,
    input.recipientName,
    input.recipientEmail,
    input.recipientPhone,
    payloadJson,
    input.whatsappTemplate,
    createdAt
  );

  const n8nUrl = process.env.N8N_WEBHOOK_URL?.trim() || '';
  if (!n8nUrl) {
    const msg = 'N8N_WEBHOOK_URL is not configured. Event logged in queue without external delivery.';
    db.prepare(
      `UPDATE integration_events SET delivery_status = 'not_configured', last_error = ? WHERE event_id = ?`
    ).run(msg, eventId);
    return { eventId, duplicate: false, deliveryStatus: 'not_configured', detail: msg };
  }

  if (!isSafeWebhookUrl(n8nUrl)) {
    const msg = 'Configured N8N_WEBHOOK_URL failed URL safety validation.';
    db.prepare(
      `UPDATE integration_events SET delivery_status = 'failed', last_error = ? WHERE event_id = ?`
    ).run(msg, eventId);
    return { eventId, duplicate: false, deliveryStatus: 'failed', detail: msg };
  }

  const secret = process.env.N8N_WEBHOOK_SECRET?.trim() || '';
  const signature = secret
    ? crypto.createHmac('sha256', secret).update(payloadJson).digest('hex')
    : '';

  let lastStatus = 0;
  let lastError = '';
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-EduConnect-Event-Id': eventId,
        'X-EduConnect-Event-Type': input.eventType,
      };
      if (secret) {
        headers['Authorization'] = `Bearer ${secret}`;
        headers['X-EduConnect-Signature'] = `sha256=${signature}`;
      }
      const resp = await fetch(n8nUrl, {
        method: 'POST',
        headers,
        body: payloadJson,
        signal: controller.signal,
      });
      clearTimeout(timer);
      lastStatus = resp.status;

      if (resp.ok) {
        const deliveredAt = new Date().toISOString();
        db.prepare(
          `UPDATE integration_events
           SET delivery_status = 'delivered', attempts = ?, last_http_status = ?, last_error = NULL, delivered_at = ?
           WHERE event_id = ?`
        ).run(attempt, lastStatus, deliveredAt, eventId);
        return {
          eventId,
          duplicate: false,
          deliveryStatus: 'delivered',
          detail: `Webhook confirmed HTTP ${lastStatus} on attempt ${attempt}.`,
        };
      }
      lastError = `Webhook responded with HTTP ${resp.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error calling n8n webhook';
    }

    db.prepare(
      `UPDATE integration_events SET attempts = ?, last_http_status = ?, last_error = ? WHERE event_id = ?`
    ).run(attempt, lastStatus || null, lastError, eventId);

    if (attempt < maxAttempts) {
      await sleep(500 * Math.pow(2, attempt - 1));
    }
  }

  db.prepare(
    `UPDATE integration_events SET delivery_status = 'failed', last_error = ? WHERE event_id = ?`
  ).run(lastError, eventId);

  return {
    eventId,
    duplicate: false,
    deliveryStatus: 'failed',
    detail: `Delivery failed after ${maxAttempts} attempts: ${lastError}`,
  };
}
