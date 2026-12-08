// Local QA for the Gumroad integration: real Express router + Neon DB,
// synthetic seller id and sale id only. Cleans up all rows it creates.
import fs from 'node:fs'
import pg from 'pg'
import express from 'express'

process.env.GUMROAD_SELLER_ID = 'qa-seller-123'
process.env.GUMROAD_PRODUCT_STARTER_URL = 'https://gumroad.com/l/shophippy-qa'
process.env.GUMROAD_PRODUCT_STARTER_LABEL = 'QA product'

const { createApiRouter, closeApiPool } = await import('../server/api.js')

const envLine = fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)
  .find((line) => line.startsWith('DATABASE_URL_UNPOOLED='))
let url = envLine.slice('DATABASE_URL_UNPOOLED='.length).trim().replace(/^"|"$/g, '').replace(/\\"/g, '"')
const db = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false } })

const reference = `SH-QA${Date.now().toString(16).slice(-6).toUpperCase()}`
const saleId = `qa-sale-${Date.now()}`
let quoteId
let passed = 0
let failed = 0
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ` — ${extra}` : ''}`)
  ok ? passed++ : failed++
}

try {
  const created = await db.query(
    `INSERT INTO public.quote_requests
       (project_type, full_name, email, phone, country, currency, budget_range, details, contact_consent, public_reference)
     VALUES ('Website', 'QA Buyer', 'qa-buyer@example.com', '+92 300 0000000', 'Pakistan', 'USD', 'Under $150',
             'A QA website request with enough detail to pass validation.', true, $1)
     RETURNING id`,
    [reference],
  )
  quoteId = created.rows[0].id

  const app = express()
  app.use('/api', createApiRouter())
  const server = app.listen(4123)
  const base = 'http://127.0.0.1:4123/api'
  const post = (fields) => fetch(`${base}/webhooks/gumroad`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields),
  })

  const products = await (await fetch(`${base}/payment/products`)).json()
  check('public product endpoint lists configured product', products.products?.length === 1, products.products?.[0]?.url)

  const bad = await post({ seller_id: 'wrong', sale_id: saleId })
  check('invalid seller rejected with 401', bad.status === 401)

  const first = await post({
    seller_id: 'qa-seller-123', sale_id: saleId, permalink: 'https://gumroad.com/l/shophippy-qa',
    email: 'qa-buyer@example.com', price: '4900', currency: 'usd',
    'url_params[quote_reference]': reference, 'url_params[source]': 'shophippy-qa',
  })
  const firstBody = await first.json()
  check('valid Ping accepted and linked', first.status === 200 && firstBody.received === true, JSON.stringify(firstBody))

  const duplicate = await post({ seller_id: 'qa-seller-123', sale_id: saleId, price: '4900' })
  const duplicateBody = await duplicate.json()
  check('duplicate Ping is idempotent', duplicate.status === 200 && duplicateBody.duplicate === true)

  const refund = await post({ seller_id: 'qa-seller-123', sale_id: saleId, refunded: 'true' })
  check('refund Ping accepted', refund.status === 200)

  const missing = await post({ seller_id: 'qa-seller-123' })
  check('Ping without sale id rejected with 400', missing.status === 400)

  const row = await db.query(
    `SELECT quote_request_id, status, price_cents, currency, permalink, url_params
     FROM public.gumroad_payments WHERE sale_id = $1`, [saleId],
  )
  const payment = row.rows[0]
  check('ledger row reflects refund and attribution', payment?.status === 'refunded'
    && payment.quote_request_id === quoteId && Number(payment.price_cents) === 4900
    && payment.url_params.quoteReference === reference, JSON.stringify(payment || {}))

  const audit = await db.query(
    `SELECT COUNT(*)::int AS c FROM public.quote_audit_events
     WHERE quote_request_id = $1 AND action = 'payment.reconciled'`, [quoteId],
  )
  check('audit events recorded', audit.rows[0].c >= 1, `${audit.rows[0].c}`)

  const unauthorized = await fetch(`${base}/admin/payments`)
  check('admin ledger requires auth', unauthorized.status === 401)

  console.log(`\n${passed} passed, ${failed} failed`)
  await new Promise((resolve) => server.close(resolve))
} finally {
  if (quoteId) {
    await db.query('DELETE FROM public.gumroad_payments WHERE sale_id = $1', [saleId])
    await db.query('DELETE FROM public.quote_audit_events WHERE quote_request_id = $1', [quoteId])
    await db.query('DELETE FROM public.quote_requests WHERE id = $1', [quoteId])
  }
  await db.end()
  await closeApiPool()
}
