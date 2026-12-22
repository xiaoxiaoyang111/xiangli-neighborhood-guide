import assert from 'node:assert/strict'

const site = new URL(process.argv[2] || 'https://localhost:18443')
assert.equal(site.protocol, 'https:', 'Run this check through the HTTPS edge')
assert.equal(site.pathname, '/')
const api = async (path, init) => {
  const response = await fetch(new URL(path, site), { ...init, signal: AbortSignal.timeout(12_000), redirect: 'manual' })
  return response
}
const json = async (path, init) => {
  const response = await api(path, init)
  assert.equal(response.status, 200, path)
  return response.json()
}

const home = await api('/')
assert.equal(home.status, 200)
assert.match(await home.text(), /巷里指南/)
assert.match(home.headers.get('strict-transport-security') || '', /max-age=/)
assert.equal(home.headers.get('x-content-type-options'), 'nosniff')
assert.match(home.headers.get('content-security-policy') || '', /frame-ancestors 'none'/)
const sandbox = await api('/try')
assert.equal(sandbox.status, 200)
assert.match(sandbox.headers.get('content-security-policy') || '', /connect-src 'none'/)

assert.equal((await json('/healthz')).status, 'UP')
assert.deepEqual(await json('/api/auth/options'), { demo: false, sms: false, portfolio: true })
assert.ok((await json('/api/catalog/filters')).districts.length > 0)
const shops = (await json('/api/shops/nearby?lng=120.138&lat=30.318')).items
assert.ok(shops.length > 0)
assert.ok((await json('/api/blogs')).length > 0)
const assistant = await json('/api/assistant/recommend', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ district: 1, open: false, budget: 5000 }),
})
assert.equal(assistant.status, 'RESULTS')
assert.equal(assistant.source, 'rules')
assert.ok(assistant.cards.length > 0)

for (const path of ['/api/me/vouchers', '/api/merchant/shops', '/api/platform/merchant-applications']) {
  assert.equal((await api(path)).status, 403, path)
}
for (const path of ['/api/auth/demo-login', '/api/auth/sms/send', '/api/vouchers/1/claim', '/api/blogs', '/api/me/merchant-applications']) {
  const response = await api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  assert.equal(response.status, 403, path)
}
for (const path of ['/swagger-ui.html', '/v3/api-docs', '/actuator/health']) {
  assert.equal((await api(path)).status, 404, path)
}

console.log('HTTPS, seed data, rule-based assistant, sandbox policy and private endpoints verified.')
