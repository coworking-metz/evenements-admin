// Calendrier local (un fichier .ics par évènement) : développement et tests, sans Nextcloud.
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const etagOf = (ics) => createHash('sha1').update(ics).digest('hex')
const conflict = () => Object.assign(new Error('Évènement modifié entre-temps par quelqu’un d’autre'), { statusCode: 409 })

export const createFileStore = (dir) => {
  const path = (id) => join(dir, `${id}.ics`)
  return {
    kind: 'files',
    async list() {
      await mkdir(dir, { recursive: true })
      const names = (await readdir(dir)).filter((n) => n.endsWith('.ics'))
      return Promise.all(names.map(async (n) => {
        const ics = await readFile(join(dir, n), 'utf8')
        return { id: n.slice(0, -4), etag: etagOf(ics), ics }
      }))
    },
    // etag === null : création (échoue si l'identifiant existe déjà)
    async put(id, ics, etag) {
      await mkdir(dir, { recursive: true })
      const current = await readFile(path(id), 'utf8').catch(() => null)
      if (etag === null ? current !== null : current === null || etagOf(current) !== etag) throw conflict()
      await writeFile(path(id), ics)
      return etagOf(ics)
    },
    async delete(id, etag) {
      const current = await readFile(path(id), 'utf8').catch(() => null)
      if (current === null) return
      if (etag && etagOf(current) !== etag) throw conflict()
      await unlink(path(id))
    },
  }
}
