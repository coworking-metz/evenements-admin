// Calendrier Nextcloud via CalDAV (Basic avec un mot de passe d'application).
import { XMLParser } from 'fast-xml-parser'

const xml = new XMLParser({ removeNSPrefix: true, ignoreAttributes: true, parseTagValue: false })
const asArray = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v])
const conflict = () => Object.assign(new Error('Évènement modifié entre-temps par quelqu’un d’autre'), { statusCode: 409 })

const QUERY = `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><d:getetag/><c:calendar-data/></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter>
</c:calendar-query>`

export const basicAuth = (user, password) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`

export const createCaldavStore = ({ baseUrl, calendarPath, user, password, fetchImpl = fetch }) => {
  const origin = baseUrl.replace(/\/$/, '')
  const collection = `${origin}${calendarPath.endsWith('/') ? calendarPath : `${calendarPath}/`}`
  const headers = { Authorization: basicAuth(user, password) }
  const request = (url, init = {}) => fetchImpl(url, { ...init, headers: { ...headers, ...init.headers }, signal: AbortSignal.timeout(20_000) })
  const urlOf = (id) => `${collection}${encodeURIComponent(id)}.ics`
  const idOf = (href) => decodeURIComponent(href.split('/').pop()).replace(/\.ics$/, '')
  const fail = async (res, what) => { throw new Error(`CalDAV : ${what} refusé (${res.status})`) }

  return {
    kind: 'nextcloud',
    async list() {
      const res = await request(collection, { method: 'REPORT', headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' }, body: QUERY })
      if (res.status !== 207) await fail(res, 'lecture du calendrier')
      const { multistatus } = xml.parse(await res.text())
      return asArray(multistatus?.response).flatMap((r) => {
        const prop = asArray(r.propstat).map((p) => p.prop).find((p) => p?.['calendar-data'])
        if (!prop) return []
        return [{ id: idOf(r.href), etag: String(prop.getetag ?? '').replaceAll('"', ''), ics: prop['calendar-data'] }]
      })
    },
    async put(id, ics, etag) {
      const res = await request(urlOf(id), {
        method: 'PUT',
        headers: { 'Content-Type': 'text/calendar; charset=utf-8', ...(etag === null ? { 'If-None-Match': '*' } : { 'If-Match': `"${etag}"` }) },
        body: ics,
      })
      if (res.status === 412) throw conflict()
      if (![200, 201, 204].includes(res.status)) await fail(res, 'enregistrement')
      return (res.headers.get('etag') ?? '').replaceAll('"', '') || null
    },
    async delete(id, etag) {
      const res = await request(urlOf(id), { method: 'DELETE', headers: etag ? { 'If-Match': `"${etag}"` } : {} })
      if (res.status === 412) throw conflict()
      if (![200, 204, 404].includes(res.status)) await fail(res, 'suppression')
    },
  }
}
