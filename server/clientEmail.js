// Client-facing reply delivery.
//
// Default behaviour is DRAFT ONLY: the pack engine always produces a
// `client-email-draft` artifact that an admin can copy-paste into a manual
// email. Outbound sending is opt-in: it requires CLIENT_EMAIL_AUTO_SEND=true
// plus working SMTP credentials, and it only happens inside the one-hour
// window after submission. This keeps the governing rule intact — nothing
// client-facing is sent until it is explicitly configured and authorized.

const REPLY_WINDOW_MS = 60 * 60 * 1000

export function replyEmailAddress() {
  const configured = String(process.env.CLIENT_REPLY_EMAIL || '').trim()
  return configured || 'shophippy.us@gmail.com'
}

export function isAutoSendEnabled() {
  return process.env.CLIENT_EMAIL_AUTO_SEND === 'true'
    && Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD)
}

export function withinReplyWindow(createdAt, now = Date.now()) {
  const submitted = new Date(createdAt).getTime()
  if (!Number.isFinite(submitted)) return false
  const age = now - submitted
  return age >= 0 && age <= REPLY_WINDOW_MS
}

export function replySubject(reference) {
  return `Your ShopHippy quote request ${reference}`
}

// The stored draft starts with suggested message headers for manual sending.
// Strip them for the actual outbound body so the email does not show them.
export function emailBodyFromDraft(draft) {
  if (typeof draft !== 'string') return ''
  const lines = draft.split(/\r?\n/)
  let start = 0
  while (start < lines.length && lines[start].trim() !== '') start++
  return lines.slice(start + 1).join('\n').trim()
}

export async function sendClientReply({ to, subject, text }) {
  if (!isAutoSendEnabled()) return { sent: false, reason: 'not-configured' }
  if (!to || !text) return { sent: false, reason: 'missing-recipient-or-body' }

  const { default: nodemailer } = await import('nodemailer')
  const port = Number(process.env.SMTP_PORT || 587)
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
  })
  try {
    const info = await transport.sendMail({
      from: process.env.CLIENT_EMAIL_FROM || process.env.SMTP_USER,
      replyTo: replyEmailAddress(),
      to,
      subject,
      text,
    })
    return { sent: true, messageId: info?.messageId || null }
  } finally {
    transport.close()
  }
}
