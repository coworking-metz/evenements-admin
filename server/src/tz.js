// Tous les évènements du coworking sont en heure de Paris. On manipule des heures « murales » sous la forme
// 'YYYY-MM-DDTHH:mm:ss' (sans fuseau) et on ne convertit en UTC que pour les UNTIL des règles de récurrence.
const TZ = 'Europe/Paris'
export const TZID = TZ

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})
const parts = (ms) => Object.fromEntries(fmt.formatToParts(ms).map((p) => [p.type, p.value]))
const offsetMs = (utcMs) => {
  const p = parts(utcMs)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(utcMs / 1000) * 1000
}

const split = (local) => {
  const [d, t = '00:00:00'] = local.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [h, mi, s = 0] = t.split(':').map(Number)
  return [y, m, day, h, mi, s]
}

/** '2026-09-01T13:30:00' (heure de Paris) → millisecondes UTC. */
export const parisToUtcMs = (local) => {
  const [y, m, d, h, mi, s] = split(local)
  const guess = Date.UTC(y, m - 1, d, h, mi, s)
  return guess - offsetMs(guess - offsetMs(guess))
}

/** Millisecondes UTC → heure de Paris 'YYYY-MM-DDTHH:mm:ss'. */
export const utcMsToParis = (ms) => {
  const p = parts(ms)
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`
}

export const pad = (n) => String(n).padStart(2, '0')
/** Millisecondes UTC → '20260901T112959Z' (forme ICS). */
export const utcMsToIcs = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
/** '2026-09-01T13:30:00' → '20260901T133000'. */
export const localToIcs = (local) => local.replace(/[-:]/g, '')
export const addDays = (local, days) => {
  const [y, m, d, h, mi, s] = split(local)
  const dt = new Date(Date.UTC(y, m - 1, d + days, h, mi, s))
  return dt.toISOString().slice(0, 19)
}
