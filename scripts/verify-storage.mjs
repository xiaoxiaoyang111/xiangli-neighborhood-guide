import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'

const project = process.env.XIANGLI_QA_PROJECT || ''
assert.match(project, /^xiangli-(qa|ci)(-[a-z0-9]+)?$/, 'Use an isolated QA Compose project')
const base = process.env.XIANGLI_QA_URL || 'http://127.0.0.1:18085'
const storage = process.env.XIANGLI_QA_STORAGE_URL || 'http://127.0.0.1:19001'
for (const url of [base, storage]) assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
const bucket = process.env.XIANGLI_STORAGE_BUCKET || 'xiangli-notes'

async function api(path, { method = 'GET', headers, body, status = 200 } = {}) {
  const response = await fetch(base + '/api' + path, {
    method, headers, body, signal: AbortSignal.timeout(15_000),
  })
  assert.equal(response.status, status, method + ' ' + path)
  return response
}

const login = await api('/auth/demo-login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ account: 'visitor-a', code: process.env.XIANGLI_DEMO_CONSUMER_CODE || '246810' }) })
const auth = { Authorization: 'Bearer ' + (await login.json()).token }
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1kAAAAASUVORK5CYII=', 'base64')
const form = new FormData()
form.set('image', new Blob([image], { type: 'image/png' }), 'qa.png')
const { id } = await (await api('/me/note-images', { method: 'POST', status: 201, headers: auth, body: form })).json()
assert.match(id, /^[0-9a-f-]{36}$/)
await api('/note-images/' + id, { status: 404 })

const { id: blog } = await (await api('/blogs', {
  method: 'POST', status: 201, headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify({ shopId: 1, title: '对象存储回归 ' + Date.now(), content: '隔离环境发布配图', imageIds: [id] }),
})).json()

const expectedOffload = [id]
try {
  if (process.env.XIANGLI_QA_STORAGE_OUTAGE === 'true') {
    const container = project + '-storage-1'
    execFileSync('docker', ['stop', container], { stdio: 'pipe', timeout: 25000 })
    try {
      const pendingForm = new FormData()
      pendingForm.set('image', new Blob([image], { type: 'image/png' }), 'offline.png')
      const pending = await (await api('/me/note-images', {
        method: 'POST', status: 201, headers: auth, body: pendingForm,
      })).json()
      assert.match(pending.id, /^[0-9a-f-]{36}$/)
      expectedOffload.push(pending.id)
      const post = await (await api('/blogs', {
        method: 'POST', status: 201, headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shopId: 1, title: '对象存储断连回归 ' + Date.now(), content: '存储断连期间发布', imageIds: [pending.id] }),
      })).json()
      try {
        const fallback = await api('/note-images/' + pending.id)
        assert.deepEqual(Buffer.from(await fallback.arrayBuffer()), image)
      } finally {
        await api('/me/content/BLOG/' + post.id, { method: 'DELETE', status: 204, headers: auth })
      }
    } finally { execFileSync('docker', ['start', container], { stdio: 'pipe', timeout: 25000 }) }
  }
  const deadline = Date.now() + 25_000
  let offloaded = false
  while (!offloaded && Date.now() < deadline) {
    const ids = expectedOffload.map(imageId => "'" + imageId + "'").join(',')
    const sql = `SELECT COUNT(*) FROM note_image WHERE id IN (${ids}) AND object_key=CONCAT('notes/',id) AND payload IS NULL`
    const row = execFileSync('docker', ['exec', '-i', '-e', 'MYSQL_PWD=' +
      (process.env.XIANGLI_DB_PASSWORD || 'local-xiangli-db'), project + '-mysql-1',
      'mysql', '-N', '-u', 'xiangli', 'xiangli'], { input: sql, encoding: 'utf8', timeout: 8000 }).trim()
    offloaded = Number(row) === expectedOffload.length
    if (!offloaded) await wait(400)
  }
  assert.ok(offloaded, 'Object key was not persisted')
  const throughApp = await api('/note-images/' + id)
  assert.deepEqual(Buffer.from(await throughApp.arrayBuffer()), image)
  assert.equal(throughApp.headers.get('content-type'), 'image/png')
  const direct = await fetch(storage + '/' + bucket + '/notes/' + id)
  assert.equal(direct.status, 403, 'The bucket must deny anonymous access')
} finally {
  await api('/me/content/BLOG/' + blog, { method: 'DELETE', status: 204, headers: auth })
}
await api('/note-images/' + id, { status: 404 })
console.log('MinIO offload, private bucket, unchanged image bytes and visibility after moderation verified.')
if (expectedOffload.length > 1) console.log('Uploads written during the outage were readable and migrated after MinIO recovered.')
