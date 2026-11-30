// Visuels des évènements : redimensionnés (JPEG, 1600 px max), puis publiés avec une URL qui finit par .jpg
// (condition pour que l'appli les reconnaisse comme visuels).
//  - Nextcloud : envoi WebDAV dans MEDIA_DIR + partage public par lien (le lien « publicpreview » sert l'image sans connexion).
//  - Local (dev) : fichiers dans DATA_DIR/media, servis par /media/<fichier>.
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { basicAuth } from './store-caldav.js'

export const MAX_SIDE = 1600

export const prepareImage = async (buffer) =>
  sharp(buffer).rotate().flatten({ background: '#ffffff' }).resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer()

export const createLocalMedia = ({ dir, publicUrl }) => ({
  kind: 'local',
  async upload(buffer) {
    await mkdir(dir, { recursive: true })
    const name = `${randomUUID()}.jpg`
    await writeFile(join(dir, name), await prepareImage(buffer))
    return { url: `${publicUrl}/media/${name}` }
  },
})

export const createNextcloudMedia = ({ baseUrl, user, password, folder, fetchImpl = fetch }) => {
  const origin = baseUrl.replace(/\/$/, '')
  const segments = folder.split('/').filter(Boolean)
  const encoded = segments.map(encodeURIComponent).join('/')
  const files = `${origin}/remote.php/dav/files/${encodeURIComponent(user)}`
  const headers = { Authorization: basicAuth(user, password) }
  const call = (url, init = {}) => fetchImpl(url, { ...init, headers: { ...headers, ...init.headers }, signal: AbortSignal.timeout(30_000) })
  let folderReady = false

  const ensureFolder = async () => {
    if (folderReady) return
    for (let i = 1; i <= segments.length; i++) {
      const res = await call(`${files}/${segments.slice(0, i).map(encodeURIComponent).join('/')}/`, { method: 'MKCOL' })
      if (![201, 405].includes(res.status)) throw new Error(`Nextcloud : dossier ${segments.slice(0, i).join('/')} inaccessible (${res.status})`)
    }
    folderReady = true
  }

  return {
    kind: 'nextcloud',
    async upload(buffer) {
      await ensureFolder()
      const name = `${randomUUID()}.jpg`
      const put = await call(`${files}/${encoded}/${name}`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: await prepareImage(buffer) })
      if (![201, 204].includes(put.status)) throw new Error(`Nextcloud : envoi refusé (${put.status})`)
      const etag = (put.headers.get('oc-etag') ?? put.headers.get('etag') ?? '').replaceAll('"', '')

      const share = await call(`${origin}/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json`, {
        method: 'POST',
        headers: { 'OCS-APIRequest': 'true', Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ path: `/${segments.join('/')}/${name}`, shareType: '3', permissions: '1' }),
      })
      const { ocs } = await share.json().catch(() => ({}))
      const token = ocs?.data?.token
      const fileId = ocs?.data?.file_source ?? Number.parseInt((put.headers.get('oc-fileid') ?? '').replace(/^0+/, ''), 10)
      if (!token) throw new Error(`Nextcloud : partage public refusé (${share.status})`)
      // Même forme que les liens déjà utilisés dans le calendrier ; `ext=.jpg` en dernier pour être reconnu comme image.
      const query = new URLSearchParams({ file: '/', fileId: String(fileId), x: String(MAX_SIDE), y: String(MAX_SIDE), a: 'true', ...(etag && { etag }) })
      return { url: `${origin}/apps/files_sharing/publicpreview/${token}?${query}&ext=.jpg` }
    },
  }
}
