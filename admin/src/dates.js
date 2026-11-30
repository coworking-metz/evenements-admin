const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
export const WEEK_ORDER = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
export const DAY_LABEL = { MO: 'lun.', TU: 'mar.', WE: 'mer.', TH: 'jeu.', FR: 'ven.', SA: 'sam.', SU: 'dim.' }
const DAY_NAME = { MO: 'lundi', TU: 'mardi', WE: 'mercredi', TH: 'jeudi', FR: 'vendredi', SA: 'samedi', SU: 'dimanche' }
const ORDINAL = { 1: 'premier', 2: 'deuxième', 3: 'troisième', 4: 'quatrième', '-1': 'dernier' }

const parse = (local) => { const [d, t = '00:00'] = local.split('T'); const [y, m, day] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(Date.UTC(y, m - 1, day, h, mi)) }
const fmt = (opts) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...opts })
export const weekdayCode = (local) => DAY_CODES[parse(local).getUTCDay()]
/** Rang du jour de la semaine dans le mois : 1 = premier jeudi… (le 5e est « dernier »). */
export const nthWeekday = (local) => { const d = parse(local); const n = Math.ceil(d.getUTCDate() / 7); return n === 5 ? -1 : n }

export const formatDay = (local) => fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(parse(local))
export const formatShort = (local) => fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(parse(local))
export const formatTime = (local) => fmt({ hour: '2-digit', minute: '2-digit' }).format(parse(local))

export const formatWhen = ({ start, end, allDay }) => {
  if (allDay) return start.slice(0, 10) === end.slice(0, 10) ? formatShort(start) : `${formatShort(start)} → ${formatShort(end)}`
  const sameDay = start.slice(0, 10) === end.slice(0, 10)
  return `${formatShort(start)} · ${formatTime(start)}${sameDay ? `–${formatTime(end)}` : ` → ${formatShort(end)} ${formatTime(end)}`}`
}

export const describeRecurrence = (r) => {
  if (!r) return ''
  if (r.custom) return 'Récurrence personnalisée'
  const every = (one, plural, feminine = false) => (r.interval > 1 ? `${feminine ? 'Toutes' : 'Tous'} les ${r.interval} ${plural}` : one)
  let text
  if (r.freq === 'DAILY') text = every('Tous les jours', 'jours')
  else if (r.freq === 'WEEKLY') text = `${every('Chaque semaine', 'semaines', true)}${r.byDay.length ? ` le ${r.byDay.map((d) => DAY_NAME[d]).join(', ')}` : ''}`
  else if (r.freq === 'MONTHLY') text = r.bySetPos && r.byDay[0] ? `Le ${ORDINAL[r.bySetPos]} ${DAY_NAME[r.byDay[0]]} ${r.interval > 1 ? `tous les ${r.interval} mois` : 'de chaque mois'}` : every('Chaque mois', 'mois')
  else text = every('Chaque année', 'ans')
  return r.until ? `${text}, jusqu’au ${formatShort(`${r.until}T00:00`)}` : text
}

/** 'YYYY-MM-DDTHH:mm:ss' ↔ valeur d'un <input datetime-local> / <input date>. */
export const toInput = (local, allDay) => (allDay ? local.slice(0, 10) : local.slice(0, 16))
export const fromInput = (value, allDay) => (allDay ? value.slice(0, 10) : value.length === 16 ? `${value}:00` : value)

/** Décale une date locale de `ms` millisecondes (calcul en « heure murale »). */
export const shift = (local, ms) => new Date(parse(local.length === 10 ? `${local}T00:00` : local).getTime() + ms).toISOString().slice(0, local.length === 10 ? 10 : 19)
export const diff = (a, b) => parse(a.length === 10 ? `${a}T00:00` : a).getTime() - parse(b.length === 10 ? `${b}T00:00` : b).getTime()
export { DAYS }
