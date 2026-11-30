// Logique métier au-dessus d'un store (CalDAV ou fichiers) : recherche par UID, verrou optimiste, séries liées.
import { createEvent, deleteOccurrence, linkSibling, occurrencesInRange, toApi, uidOf, updateEvent } from './events.js'

const notFound = () => Object.assign(new Error('Évènement introuvable'), { statusCode: 404 })

export const createService = (store) => {
  const resources = async () => (await store.list()).flatMap((r) => {
    try { return [{ ...r, uid: uidOf(r.ics) }] } catch (error) { console.error(`Ressource illisible ignorée (${r.id}) : ${error.message}`); return [] }
  })
  const find = async (uid) => (await resources()).find((r) => r.uid === uid) ?? null
  const mustFind = async (uid, etag) => {
    const r = await find(uid)
    if (!r) throw notFound()
    if (etag && r.etag && etag !== r.etag) throw Object.assign(new Error('Évènement modifié entre-temps par quelqu’un d’autre'), { statusCode: 409 })
    return r
  }

  return {
    async list() {
      return (await resources()).map((r) => {
        const e = toApi(r.ics, { etag: r.etag })
        // La liste montre la PROCHAINE date : si cette occurrence a été modifiée individuellement (exception), c'est elle qui s'affiche.
        const next = e.nextStart && e.recurrence ? toApi(r.ics, { etag: r.etag, occurrence: e.nextStart }) : null
        const shown = next?.isOverride ? next : e
        return {
          uid: e.uid, title: shown.title, location: shown.location, allDay: shown.allDay, start: e.start, end: e.end, image: shown.images[0] ?? null,
          recurrence: e.recurrence && { freq: e.recurrence.freq, interval: e.recurrence.interval, byDay: e.recurrence.byDay, bySetPos: e.recurrence.bySetPos, until: e.recurrence.until },
          nextStart: next?.isOverride ? next.start : e.nextStart, nextEnd: next?.isOverride ? next.end : e.upcoming[0]?.end ?? null,
          nextIsOverride: !!next?.isOverride, lastStart: e.lastStart,
        }
      })
    },
    async occurrences(range) {
      return (await resources()).flatMap((r) => occurrencesInRange(r.ics, range))
        .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title))
    },
    async get(uid, { occurrence } = {}) {
      const r = await mustFind(uid)
      return toApi(r.ics, { etag: r.etag, occurrence })
    },
    async create(data) {
      const { uid, ics } = createEvent(data)
      await store.put(uid, ics, null)
      return this.get(uid)
    },
    async update(uid, data, { scope = 'all', occurrence = null } = {}) {
      const r = await mustFind(uid, data.etag)
      const result = updateEvent(r.ics, data, { scope, occurrence })
      if (result.created) {
        // La série est coupée : la nouvelle ressource est créée d'abord (rien n'est perdu si la suite échoue).
        await store.put(result.created.uid, result.created.ics, null)
        await store.put(r.id, result.ics, r.etag)
        for (const siblingUid of result.siblings ?? []) {
          const sibling = await find(siblingUid)
          if (sibling) await store.put(sibling.id, linkSibling(sibling.ics, result.created.uid), sibling.etag)
        }
        return this.get(result.created.uid)
      }
      await store.put(r.id, result.ics, r.etag)
      return this.get(uid)
    },
    async remove(uid, { scope = 'all', occurrence = null, etag } = {}) {
      const r = await mustFind(uid, etag)
      if (scope === 'all') return store.delete(r.id, r.etag)
      const ics = deleteOccurrence(r.ics, { scope, occurrence })
      if (ics === null) return store.delete(r.id, r.etag)
      await store.put(r.id, ics, r.etag)
    },
  }
}
