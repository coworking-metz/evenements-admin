import assert from 'node:assert/strict'
import { mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import sharp from 'sharp'
import { startFakeNextcloud } from './harness.js'

process.env.NODE_ENV = 'test'
process.env.ADMIN_PASSWORD = 'pw'
const { buildApp } = await import('../src/app.js')
const { createCaldavStore } = await import('../src/store-caldav.js')
const { createNextcloudMedia } = await import('../src/media.js')
const { createFileStore } = await import('../src/store-files.js')

const auth = { authorization: 'Bearer pw' }
const payload = { title: 'Atelier', location: 'Racine', allDay: false, start: '2026-12-10T18:00:00', end: '2026-12-10T20:00:00', images: [], body: 'Venez', link: null }
let nc

before(async () => { nc = await startFakeNextcloud() })
after(() => nc.close())

const caldav = () => createCaldavStore({ baseUrl: nc.url, calendarPath: '/remote.php/dav/calendars/admin/cal/', user: 'admin', password: 'secret' })

test('API : refuse sans authentification', async () => {
  const app = await buildApp({ store: createFileStore(await mkdtemp(join(tmpdir(), 'ev-'))) })
  assert.equal((await app.inject('/api/events')).statusCode, 401)
  await app.close()
})

test('API sur CalDAV : créer, lister, modifier, supprimer', async () => {
  const app = await buildApp({ store: caldav(), media: { kind: 'x' } })
  const created = await app.inject({ method: 'POST', url: '/api/events', headers: auth, payload })
  assert.equal(created.statusCode, 201)
  const { uid, etag } = created.json()
  assert.equal(nc.resources.size, 1)
  assert.ok([...nc.resources.keys()][0].endsWith(`${uid}.ics`))

  const list = (await app.inject({ url: '/api/events', headers: auth })).json()
  assert.deepEqual(list.map((e) => e.title), ['Atelier'])

  const updated = await app.inject({ method: 'PUT', url: `/api/events/${uid}`, headers: auth, payload: { ...payload, title: 'Atelier bricolage', etag } })
  assert.equal(updated.statusCode, 200)
  assert.equal(updated.json().title, 'Atelier bricolage')

  // Verrou optimiste : un etag périmé est refusé
  const stale = await app.inject({ method: 'PUT', url: `/api/events/${uid}`, headers: auth, payload: { ...payload, etag } })
  assert.equal(stale.statusCode, 409)

  assert.equal((await app.inject({ method: 'DELETE', url: `/api/events/${uid}`, headers: auth })).statusCode, 204)
  assert.equal(nc.resources.size, 0)
  assert.equal((await app.inject({ url: `/api/events/${uid}`, headers: auth })).statusCode, 404)
  await app.close()
})

test('API : série coupée, la nouvelle ressource et le lien SIBLING sont écrits', async () => {
  const app = await buildApp({ store: createFileStore(await mkdtemp(join(tmpdir(), 'ev-'))), media: { kind: 'x' } })
  const { uid } = (await app.inject({ method: 'POST', url: '/api/events', headers: auth, payload: { ...payload, recurrence: { freq: 'WEEKLY', interval: 1, byDay: ['TH'] } } })).json()
  const next = (await app.inject({ url: `/api/events/${uid}`, headers: auth })).json().upcoming[2].start
  const res = await app.inject({ method: 'PUT', url: `/api/events/${uid}?scope=future&occurrence=${encodeURIComponent(next)}`, headers: auth, payload: { ...payload, title: 'Atelier du soir', start: next, end: next.replace('20:', '21:') } })
  assert.equal(res.statusCode, 200)
  const created = res.json()
  assert.notEqual(created.uid, uid)
  assert.deepEqual(created.siblings, [uid])
  const old = (await app.inject({ url: `/api/events/${uid}`, headers: auth })).json()
  assert.deepEqual(old.siblings, [created.uid])
  assert.equal(old.title, 'Atelier')
  assert.equal((await app.inject({ url: '/api/events', headers: auth })).json().length, 2)
  await app.close()
})

test('liste : la prochaine date affiche l’occurrence modifiée, pas la série', async () => {
  const app = await buildApp({ store: createFileStore(await mkdtemp(join(tmpdir(), 'ev-'))), media: { kind: 'x' } })
  const { uid } = (await app.inject({ method: 'POST', url: '/api/events', headers: auth, payload: { ...payload, start: '2030-01-03T09:00:00', end: '2030-01-03T10:00:00', images: ['https://example.org/serie.jpg'], recurrence: { freq: 'WEEKLY', interval: 1, byDay: ['TH'] } } })).json()
  const before = (await app.inject({ url: '/api/events', headers: auth })).json()[0]
  assert.equal(before.title, 'Atelier')
  assert.equal(before.nextIsOverride, false)
  await app.inject({ method: 'PUT', url: `/api/events/${uid}?scope=this&occurrence=${encodeURIComponent(before.nextStart)}`, headers: auth, payload: { ...payload, title: 'Atelier offert', location: 'Ailleurs', start: before.nextStart, end: before.nextEnd, images: ['https://example.org/exception.jpg'] } })
  const after = (await app.inject({ url: '/api/events', headers: auth })).json()[0]
  assert.equal(after.title, 'Atelier offert')
  assert.equal(after.location, 'Ailleurs')
  assert.equal(after.image, 'https://example.org/exception.jpg')
  assert.equal(after.nextIsOverride, true)
  assert.equal(after.nextStart, before.nextStart)
  await app.close()
})

test('visuels Nextcloud : redimensionné, envoyé, partagé, URL finissant par .jpg', async () => {
  const media = createNextcloudMedia({ baseUrl: nc.url, user: 'admin', password: 'secret', folder: 'Drive/Communication/Visuels' })
  const big = await sharp({ create: { width: 3200, height: 2000, channels: 3, background: '#cc8800' } }).png().toBuffer()
  const { url } = await media.upload(big)
  assert.match(url, /\/apps\/files_sharing\/publicpreview\/TOKEN123\?.*fileId=56270.*etag=deadbeef.*&ext=\.jpg$/)
  const uploaded = [...nc.files].find(([p, b]) => p.endsWith('.jpg') && b)
  assert.ok(uploaded[0].startsWith('Drive/Communication/Visuels/'))
  const meta = await sharp(uploaded[1]).metadata()
  assert.equal(meta.format, 'jpeg')
  assert.equal(meta.width, 1600)
  assert.equal(nc.shares[0].shareType, '3')
  assert.equal(nc.shares[0].permissions, '1')
})

test('API /api/media : refuse un fichier qui n’est pas une image', async () => {
  const app = await buildApp({ store: createFileStore(await mkdtemp(join(tmpdir(), 'ev-'))), media: { kind: 'x', upload: async () => ({ url: 'https://x/a.jpg' }) } })
  const boundary = 'b'
  const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--${boundary}--\r\n`
  const res = await app.inject({ method: 'POST', url: '/api/media', headers: { ...auth, 'content-type': `multipart/form-data; boundary=${boundary}` }, body })
  assert.equal(res.statusCode, 415)
  await app.close()
})

test('stockage local : lister un dossier vide', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ev-'))
  assert.deepEqual(await createFileStore(dir).list(), [])
  assert.deepEqual(await readdir(dir), [])
})
