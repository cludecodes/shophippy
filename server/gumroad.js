// Gumroad integration for Shophippy (adapted from the SehatSet pattern).
// Public data only in the browser: product permalinks and checkout URLs.
// Seller ID is used server-side to validate Ping; no access token or buyer
// payment data is ever logged or exposed to the client.

const GUMROAD_HOSTS = new Set(['gumroad.com', 'www.gumroad.com'])

function text(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return ''
}

function truthy(...values) {
  for (const value of values) {
    if (value === undefined || value === null || value === '') continue
    if (typeof value === 'boolean') {
      if (value) return true
      continue
    }
    const normalized = String(value).trim().toLowerCase()
    if (!normalized || ['false', '0', 'no', 'off', 'null'].includes(normalized)) continue
    return true
  }
  return false
}

function slugOf(value) {
  const textValue = text(value)
  if (!textValue) return ''
  try {
    return new URL(textValue).pathname.split('/').filter(Boolean).pop() || ''
  } catch {
    return textValue.replace(/^.*\//, '')
  }
}

function urlParamsOf(body) {
  const raw = body.url_params ?? body.urlParams
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {
      // Bracket-style keys below still work when metadata is not JSON.
    }
  }
  return {}
}

/** Parse a form-encoded Gumroad Ping (bracketed url_params keys included). */
export function parseGumroadPing(input) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const params = urlParamsOf(body)
  const param = (name) => text(body[`url_params[${name}]`], body[`urlParams[${name}]`], params[name])
  const rawEmail = text(body.email, body.buyer_email, param('email')).toLowerCase()
  const refunded = truthy(body.refunded, body.refunded_at, body.subscription_refunded_at)
  const chargebacked = truthy(body.chargebacked, body.chargebacked_at)
  const cancelled = truthy(body.cancelled, body.cancelled_at, body.subscription_cancelled_at, body.ended, body.ended_at)
  const status = refunded ? 'refunded' : chargebacked ? 'chargebacked' : cancelled ? 'cancelled' : 'paid'
  const price = text(body.price, body.total, body.amount)
  const priceCents = /^\d+$/.test(price) ? Number(price) : null

  return {
    sellerId: text(body.seller_id, body.sellerId),
    saleId: text(body.sale_id, body.order_id, body.id, param('sale_id')),
    subscriptionId: text(body.subscription_id, param('subscription_id')),
    productId: text(body.product_id, param('product_id')),
    permalink: slugOf(text(body.permalink, body.product_permalink, param('permalink'))),
    email: rawEmail.includes('@') ? rawEmail : '',
    currency: text(body.currency).toUpperCase().slice(0, 10) || null,
    priceCents,
    status,
    urlParams: {
      quoteReference: param('quote_reference'),
      source: param('source'),
      email: rawEmail.includes('@') ? rawEmail : '',
    },
  }
}

export function isAuthorizedSeller(ping) {
  const expected = text(process.env.GUMROAD_SELLER_ID)
  return Boolean(expected && ping.sellerId && expected === ping.sellerId)
}

/** Only allow Gumroad hosts as checkout destinations (no open redirects). */
export function sanitizeProductUrl(value) {
  const candidate = text(value)
  if (!candidate || candidate.endsWith('/l/')) return null
  try {
    const url = new URL(candidate)
    if (url.protocol !== 'https:' || !GUMROAD_HOSTS.has(url.hostname)) return null
    if (!url.pathname.startsWith('/l/') || url.pathname.length <= 3) return null
    return url.toString()
  } catch {
    return null
  }
}

/** Product links are configured as GUMROAD_PRODUCT_<KEY>_URL / _LABEL. */
export function configuredProducts(env = process.env) {
  const products = []
  for (const [key, value] of Object.entries(env)) {
    const match = /^GUMROAD_PRODUCT_([A-Z0-9_]+)_URL$/.exec(key)
    if (!match) continue
    const url = sanitizeProductUrl(value)
    if (!url) continue
    const labelKey = `GUMROAD_PRODUCT_${match[1]}_LABEL`
    const label = text(env[labelKey]) || match[1].toLowerCase().replace(/_/g, ' ')
    products.push({ key: match[1].toLowerCase(), label, url })
  }
  return products.sort((a, b) => a.label.localeCompare(b.label))
}

/** Append attribution params to a configured product URL. */
export function buildCheckoutUrl(baseUrl, params = {}) {
  const clean = sanitizeProductUrl(baseUrl)
  if (!clean) return null
  const url = new URL(clean)
  for (const [key, value] of Object.entries(params)) {
    const safe = text(value)
    if (safe) url.searchParams.set(key, safe)
  }
  return url.toString()
}
