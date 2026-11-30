// Remplit le calendrier local (server/data/calendar) depuis un export .ics : un fichier par évènement (UID),
// exceptions de récurrence comprises. Usage : npm run seed -- chemin/vers/export.ics
import ICAL from 'ical.js'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [source] = process.argv.slice(2)
if (!source) { console.error('Usage : npm run seed -- export.ics'); process.exit(1) }
const cal = new ICAL.Component(ICAL.parse(await readFile(source, 'utf8')))
const crlf = (text) => text.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n') // ical.js sort déjà du CRLF
const timezone = cal.getFirstSubcomponent('vtimezone')?.toString() ?? ''
const byUid = Map.groupBy(cal.getAllSubcomponents('vevent'), (v) => v.getFirstPropertyValue('uid'))
const dir = join(process.env.DATA_DIR || 'server/data', 'calendar')
await mkdir(dir, { recursive: true })
for (const [uid, vevents] of byUid) {
  await writeFile(join(dir, `${uid}.ics`), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//seed//FR\r\n${crlf(timezone)}\r\n${vevents.map((v) => crlf(v.toString())).join('\r\n')}\r\nEND:VCALENDAR\r\n`)
}
console.log(`${byUid.size} évènements écrits dans ${dir}`)
