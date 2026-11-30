import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'
import { timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SSO_ENABLED, SSO_PARTIAL, registerAuth, sessionUser } from './auth.js'
import { createLocalMedia, createNextcloudMedia } from './media.js'
import { createService } from './service.js'
import { createCaldavStore } from './store-caldav.js'
import { createFileStore } from './store-files.js'

const here = dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.EVENTS_PORT || 3100)
const HOST = process.env.EVENTS_HOST || '127.0.0.1'
const DATA_DIR = resolve(process.env.DATA_DIR || join(here, '..', 'data'))
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '')
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin'
const { NEXTCLOUD_URL, NEXTCLOUD_USER, NEXTCLOUD_APP_PASSWORD, CALENDAR_PATH, MEDIA_DIR } = process.env
// EVENTS_LOCAL=1 : calendrier et visuels locaux même si les accès Nextcloud sont renseignés (développer sans toucher au vrai calendrier)
const NEXTCLOUD = !!(NEXTCLOUD_URL && NEXTCLOUD_USER && NEXTCLOUD_APP_PASSWORD && CALENDAR_PATH) && process.env.EVENTS_LOCAL !== '1'

export const buildApp = async ({ store, media } = {}) => {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test', bodyLimit: 2 * 1024 * 1024 })
  await app.register(multipart, { limits: { fileSize: 25 * 1024 * 1024, files: 1 } })

  store ??= NEXTCLOUD
    ? createCaldavStore({ baseUrl: NEXTCLOUD_URL, calendarPath: CALENDAR_PATH, user: NEXTCLOUD_USER, password: NEXTCLOUD_APP_PASSWORD })
    : createFileStore(join(DATA_DIR, 'calendar'))
  media ??= NEXTCLOUD && MEDIA_DIR
    ? createNextcloudMedia({ baseUrl: NEXTCLOUD_URL, user: NEXTCLOUD_USER, password: NEXTCLOUD_APP_PASSWORD, folder: MEDIA_DIR })
    : createLocalMedia({ dir: join(DATA_DIR, 'media'), publicUrl: PUBLIC_URL })
  const events = createService(store)

  if (SSO_PARTIAL) app.log.warn('SSO WordPress incomplet : il faut WP_URL, WP_CLIENT_ID et SESSION_SECRET. Retour au mot de passe admin.')
  if (!SSO_ENABLED && ADMIN_PASSWORD === 'admin') app.log.warn('ADMIN_PASSWORD non défini : mot de passe par défaut "admin".')
  app.log.info(`calendrier : ${store.kind} · visuels : ${media.kind}`)

  const safeEqual = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y) }
  const adminOnly = async (req, reply) => {
    if (sessionUser(req)) return
    if (!SSO_ENABLED && safeEqual((req.headers.authorization || '').replace(/^Bearer\s+/i, ''), ADMIN_PASSWORD)) return
    reply.code(401).send({ error: 'unauthorized' })
  }

  app.setErrorHandler((error, req, reply) => {
    const status = error.statusCode && error.statusCode < 500 ? error.statusCode : 500
    if (status === 500) req.log.error({ err: error }, 'erreur')
    reply.code(status).send({ error: status === 500 ? 'Erreur serveur' : error.message })
  })

  app.get('/api/health', async () => ({ ok: true }))
  registerAuth(app)
  app.post('/api/login', async (req, reply) => {
    if (SSO_ENABLED) return reply.code(404).send({ error: 'login par mot de passe désactivé (SSO)' })
    if (!safeEqual(req.body?.password ?? '', ADMIN_PASSWORD)) return reply.code(401).send({ error: 'bad password' })
    return { ok: true }
  })
  app.get('/api/info', { preHandler: adminOnly }, async () => ({
    calendar: store.kind, media: media.kind,
    nextcloudCalendarUrl: store.kind === 'nextcloud' ? `${NEXTCLOUD_URL.replace(/\/$/, '')}/apps/calendar` : null,
  }))

  const scopeOf = (q) => ({ scope: ['all', 'this', 'future'].includes(q.scope) ? q.scope : 'all', occurrence: q.occurrence || null })

  app.get('/api/occurrences', { preHandler: adminOnly }, async (req, reply) => {
    const { from, to } = req.query
    const day = /^\d{4}-\d{2}-\d{2}$/
    if (!day.test(from ?? '') || !day.test(to ?? '') || to < from) return reply.code(400).send({ error: 'Période invalide' })
    if (Date.parse(to) - Date.parse(from) > 100 * 86_400_000) return reply.code(400).send({ error: 'Période trop longue' })
    return events.occurrences({ from, to })
  })
  app.get('/api/events', { preHandler: adminOnly }, async () => events.list())
  app.get('/api/events/:uid', { preHandler: adminOnly }, async (req) => events.get(req.params.uid, { occurrence: req.query.occurrence || null }))
  app.post('/api/events', { preHandler: adminOnly }, async (req, reply) => reply.code(201).send(await events.create(req.body ?? {})))
  app.put('/api/events/:uid', { preHandler: adminOnly }, async (req) => events.update(req.params.uid, req.body ?? {}, scopeOf(req.query)))
  app.delete('/api/events/:uid', { preHandler: adminOnly }, async (req, reply) => {
    await events.remove(req.params.uid, { ...scopeOf(req.query), etag: req.query.etag || undefined })
    return reply.code(204).send()
  })

  app.post('/api/media', { preHandler: adminOnly }, async (req, reply) => {
    const file = await req.file()
    if (!file) return reply.code(400).send({ error: 'Aucun fichier' })
    if (!file.mimetype.startsWith('image/')) return reply.code(415).send({ error: 'Le fichier doit être une image' })
    try {
      return await media.upload(await file.toBuffer())
    } catch (error) {
      if (error.message?.includes('Input buffer') || error.message?.includes('unsupported image format')) return reply.code(415).send({ error: 'Image illisible' })
      throw error
    }
  })

  if (media.kind === 'local') {
    await mkdir(join(DATA_DIR, 'media'), { recursive: true })
    await app.register(fastifyStatic, { root: join(DATA_DIR, 'media'), prefix: '/media/', decorateReply: false })
  }

  const dist = join(here, '..', '..', 'admin', 'dist')
  if (existsSync(dist)) {
    await app.register(fastifyStatic, { root: dist, wildcard: false })
    app.setNotFoundHandler((req, reply) => (req.url.startsWith('/api/') ? reply.code(404).send({ error: 'not found' }) : reply.sendFile('index.html')))
  }
  return app
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = await buildApp()
  await app.listen({ port: PORT, host: HOST })
}
