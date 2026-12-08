// Gumroad Ping parsing, seller validation and checkout URL tests (no network).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCheckoutUrl,
  configuredProducts,
  isAuthorizedSeller,
  parseGumroadPing,
  sanitizeProductUrl,
} from '../server/gumroad.js'

test('parses form-encoded Ping including bracketed url_params', () => {
  const ping = parseGumroadPing({
    seller_id: '7367341324343',
    sale_id: 'sale-1',
    permalink: 'https://gumroad.com/l/shophippy-starter',
    email: 'Buyer@Example.com',
    price: '4900',
    currency: 'usd',
    'url_params[quote_reference]': 'SH-ABC12345',
    'url_params[source]': 'shophippy-admin',
  })
  assert.equal(ping.sellerId, '7367341324343')
  assert.equal(ping.saleId, 'sale-1')
  assert.equal(ping.permalink, 'shophippy-starter')
  assert.equal(ping.email, 'buyer@example.com')
  assert.equal(ping.priceCents, 4900)
  assert.equal(ping.currency, 'USD')
  assert.equal(ping.status, 'paid')
  assert.equal(ping.urlParams.quoteReference, 'SH-ABC12345')
  assert.equal(ping.urlParams.source, 'shophippy-admin')
})

test('parses nested url_params and refund/cancel states', () => {
  const ping = parseGumroadPing({
    seller_id: 's', sale_id: 'sale-2', refunded: 'true',
    url_params: { quote_reference: 'SH-X', user_id: 'u1' },
  })
  assert.equal(ping.status, 'refunded')
  assert.equal(ping.urlParams.quoteReference, 'SH-X')
  assert.equal(parseGumroadPing({ sale_id: 'x', cancelled: true }).status, 'cancelled')
  assert.equal(parseGumroadPing({ sale_id: 'x', chargebacked: true }).status, 'chargebacked')
})

test('seller validation requires a configured matching seller id', () => {
  const ping = parseGumroadPing({ seller_id: 'abc', sale_id: 'x' })
  delete process.env.GUMROAD_SELLER_ID
  assert.equal(isAuthorizedSeller(ping), false)
  process.env.GUMROAD_SELLER_ID = 'abc'
  assert.equal(isAuthorizedSeller(ping), true)
  assert.equal(isAuthorizedSeller(parseGumroadPing({ seller_id: 'wrong', sale_id: 'x' })), false)
  delete process.env.GUMROAD_SELLER_ID
})

test('only Gumroad product URLs are accepted', () => {
  assert.equal(sanitizeProductUrl('https://gumroad.com/l/shophippy-starter'), 'https://gumroad.com/l/shophippy-starter')
  assert.equal(sanitizeProductUrl('https://gumroad.com/l/'), null)
  assert.equal(sanitizeProductUrl('https://evil.example/l/product'), null)
  assert.equal(sanitizeProductUrl('http://gumroad.com/l/product'), null)
})

test('product config reads env links and skips placeholders', () => {
  const env = {
    GUMROAD_PRODUCT_STARTER_URL: 'https://gumroad.com/l/shophippy-starter',
    GUMROAD_PRODUCT_STARTER_LABEL: 'Starter package',
    GUMROAD_PRODUCT_PRO_URL: 'https://gumroad.com/l/',
    OTHER: 'x',
  }
  const products = configuredProducts(env)
  assert.equal(products.length, 1)
  assert.equal(products[0].key, 'starter')
  assert.equal(products[0].label, 'Starter package')
})

test('checkout URL adds attribution params safely', () => {
  const url = buildCheckoutUrl('https://gumroad.com/l/shophippy-starter', {
    quote_reference: 'SH-ABC12345',
    email: 'buyer@example.com',
    source: 'shophippy-admin',
    empty: '',
  })
  const parsed = new URL(url)
  assert.equal(parsed.searchParams.get('quote_reference'), 'SH-ABC12345')
  assert.equal(parsed.searchParams.get('email'), 'buyer@example.com')
  assert.equal(parsed.searchParams.get('source'), 'shophippy-admin')
  assert.equal(parsed.searchParams.has('empty'), false)
  assert.equal(buildCheckoutUrl('https://evil.example/l/x', {}), null)
})
