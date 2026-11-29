// One-time (and re-runnable) backfill: generate the client email draft
// artifact for quote requests created before the draft feature existed.
// Idempotent: requests that already have a draft are skipped.
import fs from 'node:fs'
import pg from 'pg'
import { generatePack } from '../server/packEngine.js'
import { replyEmailAddress } from '../server/clientEmail.js'

const envLine = fs
  .readFileSync('.env.local', 'utf8')
  .split(/\r?\n/)
  .find((line) => line.startsWith('DATABASE_URL_UNPOOLED='))
let url = envLine.slice('DATABASE_URL_UNPOOLED='.length).trim()
if (url.startsWith('"') && url.endsWith('"')) url = url.slice(1, -1)
url = url.replace(/\\"/g, '"')

const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false } })
try {
  const pending = await pool.query(
    `SELECT q.* FROM public.quote_requests q
     WHERE NOT EXISTS (
       SELECT 1 FROM public.quote_artifacts a
       WHERE a.quote_request_id = q.id AND a.artifact_type = 'client-email-draft'
     )
     ORDER BY q.created_at ASC`,
  )
  console.log(`requests needing a draft: ${pending.rowCount}`)

  for (const row of pending.rows) {
    const quote = {
      id: row.id,
      publicReference: row.public_reference,
      projectType: row.project_type,
      fullName: row.full_name,
      email: row.email,
      phone: row.phone,
      country: row.country,
      company: row.company,
      currency: row.currency,
      budgetRange: row.budget_range,
      details: row.details,
      contactConsent: row.contact_consent,
      formData: row.form_data,
      rawSubmission: row.raw_submission,
      createdAt: row.created_at,
    }
    const draft = generatePack(quote).artifacts.find((item) => item.type === 'client-email-draft')
    if (!draft) {
      console.log(`  ${row.public_reference || row.id}: generation failed, skipped`)
      continue
    }
    await pool.query('BEGIN')
    try {
      await pool.query(
        `INSERT INTO public.quote_artifacts
           (quote_request_id, artifact_type, title, content, format, version, generated_by)
         VALUES ($1, $2, $3, $4, $5, 1, 'backfill-v1')`,
        [row.id, draft.type, draft.title, draft.content, draft.format],
      )
      await pool.query(
        `INSERT INTO public.quote_audit_events (quote_request_id, actor, action, entity, detail)
         VALUES ($1, 'system', 'client_email.draft_backfilled', 'client-email-draft', $2)`,
        [row.id, JSON.stringify({ replyTo: replyEmailAddress(), generatedBy: 'backfill-v1' })],
      )
      await pool.query('COMMIT')
      console.log(`  ${row.public_reference || row.id}: draft created (${draft.content.length} chars)`)
    } catch (error) {
      await pool.query('ROLLBACK')
      console.log(`  ${row.public_reference || row.id}: failed — ${error.message}`)
    }
  }
} finally {
  await pool.end()
}
