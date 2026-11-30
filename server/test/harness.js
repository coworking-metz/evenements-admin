// Faux serveur Nextcloud (CalDAV + WebDAV + OCS) en mémoire, pour tester les clients sans réseau.
import { createServer } from 'node:http'

export const startFakeNextcloud = async () => {
  const resources = new Map() // nom → { ics, etag }
  const files = new Map()
  const shares = []
  const calls = []
  let counter = 0
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = Buffer.concat(chunks)
    calls.push({ method: req.method, url: req.url, headers: req.headers })
    if (req.headers.authorization !== `Basic ${Buffer.from('admin:secret').toString('base64')}`) { res.writeHead(401).end(); return }
    const url = decodeURIComponent(req.url.split('?')[0])
    if (url.startsWith('/remote.php/dav/calendars/admin/cal/')) {
      const name = url.split('/').pop()
      if (req.method === 'REPORT') {
        const items = [...resources].map(([n, r]) => `<d:response><d:href>/remote.php/dav/calendars/admin/cal/${n}</d:href><d:propstat><d:prop><d:getetag>"${r.etag}"</d:getetag><cal:calendar-data>${r.ics.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</cal:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`).join('')
        res.writeHead(207, { 'Content-Type': 'application/xml' }).end(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">${items}</d:multistatus>`)
      } else if (req.method === 'PUT') {
        const current = resources.get(name)
        if ((req.headers['if-none-match'] === '*' && current) || (req.headers['if-match'] && current?.etag !== req.headers['if-match'].replaceAll('"', ''))) { res.writeHead(412).end(); return }
        const etag = `etag${++counter}`
        resources.set(name, { ics: body.toString(), etag })
        res.writeHead(current ? 204 : 201, { ETag: `"${etag}"` }).end()
      } else if (req.method === 'DELETE') {
        resources.delete(name); res.writeHead(204).end()
      } else res.writeHead(405).end()
      return
    }
    if (url.startsWith('/remote.php/dav/files/admin/')) {
      const path = url.slice('/remote.php/dav/files/admin/'.length)
      if (req.method === 'MKCOL') { res.writeHead(files.has(path) ? 405 : 201).end(); files.set(path, null); return }
      if (req.method === 'PUT') { files.set(path, body); res.writeHead(201, { 'OC-FileId': '00056270ocabc', 'OC-ETag': '"deadbeef"' }).end(); return }
    }
    if (url === '/ocs/v2.php/apps/files_sharing/api/v1/shares' && req.method === 'POST') {
      const form = new URLSearchParams(body.toString()); shares.push(Object.fromEntries(form))
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ocs: { data: { token: 'TOKEN123', file_source: 56270 } } })); return
    }
    res.writeHead(404).end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}`, resources, files, shares, calls, close: () => server.close() }
}
