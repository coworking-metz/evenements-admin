// Évènements iCalendar : lecture, création, modification et suppression d'une occurrence / des suivantes / de la série.
// Fonctions pures sur du texte ICS (un « ressource » CalDAV = un VCALENDAR = un évènement + ses exceptions).
// On modifie les VEVENT existants plutôt que de les recréer : les propriétés inconnues (RELATED-TO, TRANSP, X-…) sont conservées.
import ICAL from 'ical.js'
import { randomUUID } from 'node:crypto'
import { composeDescription, parseDescription } from './eventFormat.js'
import { TZID, addDays, parisToUtcMs, utcMsToIcs, utcMsToParis } from './tz.js'

const PRODID = '-//Le Poulailler//Evenements Admin//FR'
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const SUPPORTED_FREQ = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']
const MAX_ITERATIONS = 4000

const VTIMEZONE = `BEGIN:VTIMEZONE
TZID:Europe/Paris
BEGIN:DAYLIGHT
TZNAME:CEST
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZNAME:CET
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`

// ---------- lecture ----------

const isUtc = (time) => time.zone === ICAL.Timezone.utcTimezone || time.zone?.tzid === 'UTC'

/** ICAL.Time → heure de Paris 'YYYY-MM-DDTHH:mm:ss' (les dates seules deviennent minuit). */
export const localOf = (time) => {
  if (time.isDate) return `${time.toString()}T00:00:00`
  if (isUtc(time)) return utcMsToParis(time.toUnixTime() * 1000)
  return time.toString()
}

const wallMs = (local) => {
  const [d, t = '00:00:00'] = local.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [h, mi, s = 0] = t.split(':').map(Number)
  return Date.UTC(y, m - 1, day, h, mi, s)
}

export const parseResource = (ics) => {
  const cal = new ICAL.Component(ICAL.parse(ics))
  const vevents = cal.getAllSubcomponents('vevent')
  const master = vevents.find((v) => !v.hasProperty('recurrence-id')) ?? vevents[0]
  if (!master) throw new Error('Ressource sans VEVENT')
  return { cal, master, overrides: vevents.filter((v) => v !== master && v.hasProperty('recurrence-id')) }
}

export const uidOf = (ics) => parseResource(ics).master.getFirstPropertyValue('uid')

const siblingsOf = (vevent) =>
  vevent.getAllProperties('related-to').filter((p) => (p.getParameter('reltype') ?? 'PARENT') === 'SIBLING').map((p) => p.getFirstValue())

const exdatesOf = (master) => new Set(master.getAllProperties('exdate').flatMap((p) => p.getValues().map(localOf)))

const durationMs = (master) => {
  const start = master.getFirstPropertyValue('dtstart')
  const end = master.getFirstPropertyValue('dtend')
  if (!end) return start.isDate ? 86_400_000 : 0
  return wallMs(localOf(end)) - wallMs(localOf(start))
}

const addMs = (local, ms) => new Date(wallMs(local) + ms).toISOString().slice(0, 19)

/** Occurrences (heure de Paris) d'un évènement, exceptions EXDATE exclues, dans l'ordre. `visit` renvoie false pour s'arrêter. */
const walk = (master, visit) => {
  const start = master.getFirstPropertyValue('dtstart')
  const rule = master.getFirstPropertyValue('rrule')
  const duration = durationMs(master)
  if (!rule) {
    visit({ start: localOf(start), end: addMs(localOf(start), duration), index: 0 })
    return
  }
  const excluded = exdatesOf(master)
  const iterator = new ICAL.RecurIterator({ rule, dtstart: start })
  let index = 0
  for (let time = iterator.next(), guard = 0; time && guard < MAX_ITERATIONS; time = iterator.next(), guard++) {
    const local = localOf(time)
    if (excluded.has(local)) { index++; continue }
    if (visit({ start: local, end: addMs(local, duration), index: index++ }) === false) return
  }
}

export const occurrencesBetween = (master, { from = '0000-01-01T00:00:00', limit = 12 } = {}) => {
  const out = []
  walk(master, (o) => {
    if (o.end >= from) out.push(o)
    return out.length < limit
  })
  return out
}

/** Dernière occurrence d'une série finie (UNTIL ou COUNT) ; null pour une série sans fin. */
const lastOccurrence = (master) => {
  const rule = master.getFirstPropertyValue('rrule')
  if (rule && !rule.until && !rule.count) return null
  let last = null
  walk(master, (o) => { last = o })
  return last
}

/** Rang d'une occurrence (début d'origine) dans la série, -1 si elle n'existe pas. On s'arrête dès qu'on l'a dépassée. */
const indexOfOccurrence = (master, occurrence) => {
  let found = -1
  let position = 0
  walk(master, (o) => {
    if (o.start === occurrence) { found = position; return false }
    position++
    return o.start < occurrence
  })
  return found
}

// ---------- récurrence ----------

const recurrenceOf = (master) => {
  const rule = master.getFirstPropertyValue('rrule')
  if (!rule) return null
  const { BYDAY = [], BYSETPOS = [], BYMONTHDAY = [], ...rest } = rule.parts ?? {}
  const supported = SUPPORTED_FREQ.includes(rule.freq) && !Object.keys(rest).length && BYDAY.every((d) => /^(SU|MO|TU|WE|TH|FR|SA)$/.test(d)) && BYSETPOS.length <= 1 && BYMONTHDAY.length <= 1
  // La date de fin affichée est celle de la dernière occurrence (UNTIL est souvent « veille de la suivante à 13:29:59Z »).
  let until = null
  if (rule.until) until = lastOccurrence(master)?.start.slice(0, 10) ?? localOf(rule.until).slice(0, 10)
  return {
    freq: rule.freq, interval: rule.interval || 1, byDay: BYDAY, bySetPos: BYSETPOS[0] ?? null, byMonthDay: BYMONTHDAY[0] ?? null,
    until, count: rule.count ?? null, custom: !supported, rule: rule.toString(),
  }
}

/** Règle ICS depuis le modèle de l'API. `until` est un jour inclus ('YYYY-MM-DD'). */
export const buildRule = (rec, { start, allDay }) => {
  if (!SUPPORTED_FREQ.includes(rec.freq)) throw new Error(`Fréquence non gérée : ${rec.freq}`)
  const weekday = WEEKDAYS[new Date(`${start.slice(0, 10)}T12:00:00Z`).getUTCDay()]
  const parts = [`FREQ=${rec.freq}`]
  if (rec.interval > 1) parts.push(`INTERVAL=${Math.floor(rec.interval)}`)
  const byDay = rec.byDay?.length ? rec.byDay : rec.freq === 'WEEKLY' || (rec.freq === 'MONTHLY' && rec.bySetPos) ? [weekday] : []
  if (byDay.length) parts.push(`BYDAY=${byDay.join(',')}`)
  if (rec.freq === 'MONTHLY' && rec.bySetPos) parts.push(`BYSETPOS=${rec.bySetPos}`)
  if (rec.freq === 'MONTHLY' && !rec.bySetPos && rec.byMonthDay) parts.push(`BYMONTHDAY=${rec.byMonthDay}`)
  if (rec.until) parts.push(`UNTIL=${allDay ? rec.until.replaceAll('-', '') : utcMsToIcs(parisToUtcMs(`${rec.until}T23:59:59`))}`)
  else if (rec.count) parts.push(`COUNT=${Math.floor(rec.count)}`)
  return parts.join(';')
}

// ---------- vers / depuis l'API ----------

const text = (vevent, name) => vevent.getFirstPropertyValue(name) ?? ''

/** Représentation JSON d'un VEVENT (maître, ou exception si `occurrenceStart` est fourni). */
const readFields = (vevent, master) => {
  const startProp = vevent.getFirstPropertyValue('dtstart')
  const allDay = startProp.isDate
  const endProp = vevent.getFirstPropertyValue('dtend')
  let start = localOf(startProp)
  let end = endProp ? localOf(endProp) : addMs(start, durationMs(master))
  if (allDay) { start = start.slice(0, 10); end = addDays(end, -1).slice(0, 10) }
  const { images, link, extraLinks, body, config } = parseDescription(text(vevent, 'description'))
  const { shufflePicturesOrder = false, ...otherConfig } = config
  return { title: text(vevent, 'summary'), location: text(vevent, 'location'), allDay, start, end, images, link, extraLinks, body, shufflePicturesOrder, config: otherConfig }
}

export const toApi = (ics, { etag = null, now = utcMsToParis(Date.now()), occurrence = null } = {}) => {
  const { master, overrides } = parseResource(ics)
  const uid = master.getFirstPropertyValue('uid')
  const base = readFields(master, master)
  const upcoming = occurrencesBetween(master, { from: now, limit: 12 })
  const last = master.hasProperty('rrule') ? lastOccurrence(master) : { start: localOf(master.getFirstPropertyValue('dtstart')) }
  const event = {
    uid, etag, ...base, seriesStart: base.start, seriesEnd: base.end,
    recurrence: recurrenceOf(master),
    siblings: siblingsOf(master),
    overrides: overrides.map((o) => ({ recurrenceId: localOf(o.getFirstPropertyValue('recurrence-id')), title: text(o, 'summary') })),
    upcoming,
    nextStart: upcoming[0]?.start ?? null,
    lastStart: last?.start ?? upcoming.at(-1)?.start ?? base.start,
  }
  if (!occurrence) return event
  // Vue d'une occurrence précise : les valeurs de l'exception si elle existe, sinon celles de la série décalées à cette date.
  const override = overrides.find((o) => localOf(o.getFirstPropertyValue('recurrence-id')) === occurrence)
  if (override) return { ...event, ...readFields(override, master), occurrence, isOverride: true }
  const shift = wallMs(occurrence) - wallMs(base.allDay ? `${base.start}T00:00:00` : base.start)
  const shifted = (v) => (base.allDay ? addMs(`${v}T00:00:00`, shift).slice(0, 10) : addMs(v, shift))
  return { ...event, start: shifted(base.start), end: shifted(base.end), occurrence, isOverride: false }
}

/**
 * Occurrences d'un évènement qui touchent la période [from, to] (jours 'YYYY-MM-DD', bornes incluses), exceptions appliquées :
 * une occurrence modifiée prend ses propres dates, une occurrence supprimée (EXDATE) n'apparaît pas.
 * `occurrence` est le début d'origine (l'identifiant à renvoyer à l'API pour la modifier), null pour un évènement unique.
 */
export const occurrencesInRange = (ics, { from, to }) => {
  const { master, overrides } = parseResource(ics)
  const uid = master.getFirstPropertyValue('uid')
  const recurring = master.hasProperty('rrule')
  const overridden = new Map(overrides.map((o) => [localOf(o.getFirstPropertyValue('recurrence-id')), o]))
  const out = []
  const add = (vevent, { occurrence, start, end, override }) => {
    const fields = readFields(vevent, master)
    const allDay = vevent.getFirstPropertyValue('dtstart').isDate
    // Dernier jour touché : une fin à minuit pile (ou une journée entière, DTEND exclusif) appartient au jour précédent.
    const lastDay = end > start && (allDay || end.slice(11) === '00:00:00') ? addDays(end, -1).slice(0, 10) : end.slice(0, 10)
    if (lastDay < from || start.slice(0, 10) > to) return
    out.push({ uid, occurrence, title: fields.title, location: fields.location, start, end, allDay, lastDay, image: fields.images[0] ?? null, recurring, override })
  }
  walk(master, (o) => {
    if (o.start.slice(0, 10) > to) return false
    if (!overridden.has(o.start)) add(master, { occurrence: recurring ? o.start : null, start: o.start, end: o.end, override: false })
    return true
  })
  for (const [occurrence, vevent] of overridden) {
    const start = localOf(vevent.getFirstPropertyValue('dtstart'))
    const endProp = vevent.getFirstPropertyValue('dtend')
    add(vevent, { occurrence, start, end: endProp ? localOf(endProp) : start, override: true })
  }
  return out.sort((a, b) => a.start.localeCompare(b.start))
}

// ---------- écriture ----------

const setTime = (vevent, name, value, allDay) => {
  vevent.removeAllProperties(name)
  const prop = new ICAL.Property(name, vevent)
  if (allDay) prop.setValue(ICAL.Time.fromDateString(value.slice(0, 10)))
  else { prop.setParameter('tzid', TZID); prop.setValue(ICAL.Time.fromString(value)) }
  vevent.addProperty(prop)
}

const setText = (vevent, name, value) => {
  vevent.removeAllProperties(name)
  if (value) vevent.addPropertyWithValue(name, value)
}

const stamp = (vevent, { created = false } = {}) => {
  const now = ICAL.Time.fromJSDate(new Date(), true)
  if (created) { vevent.removeAllProperties('created'); vevent.addPropertyWithValue('created', now) }
  vevent.removeAllProperties('last-modified'); vevent.addPropertyWithValue('last-modified', now)
  vevent.removeAllProperties('dtstamp'); vevent.addPropertyWithValue('dtstamp', now)
  vevent.updatePropertyWithValue('sequence', Number(vevent.getFirstPropertyValue('sequence') ?? -1) + 1)
}

const validate = (data) => {
  if (!String(data.title ?? '').trim()) throw Object.assign(new Error('Le titre est obligatoire'), { statusCode: 400 })
  const okDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(v)
  if (!okDate(data.start) || !okDate(data.end)) throw Object.assign(new Error('Dates invalides'), { statusCode: 400 })
  if (data.end < data.start) throw Object.assign(new Error('La fin précède le début'), { statusCode: 400 })
}

const normalizeTimes = (data) => {
  const full = (v) => (v.length === 10 ? `${v}T00:00:00` : v.length === 16 ? `${v}:00` : v)
  return data.allDay
    ? { start: data.start.slice(0, 10), end: addDays(`${data.end.slice(0, 10)}T00:00:00`, 1).slice(0, 10) } // DTEND exclusif
    : { start: full(data.start), end: full(data.end) }
}

/** Applique les champs de l'API à un VEVENT. */
const writeFields = (vevent, data, previous = {}) => {
  const { start, end } = normalizeTimes(data)
  setText(vevent, 'summary', data.title.trim())
  setText(vevent, 'location', (data.location ?? '').trim())
  setText(vevent, 'description', composeDescription({
    images: data.images, link: data.link, extraLinks: data.extraLinks ?? previous.extraLinks,
    body: data.body, config: { ...(previous.config ?? {}), ...(data.config ?? {}), shufflePicturesOrder: !!data.shufflePicturesOrder },
  }))
  setTime(vevent, 'dtstart', start, !!data.allDay)
  setTime(vevent, 'dtend', end, !!data.allDay)
  if (!vevent.hasProperty('status')) vevent.addPropertyWithValue('status', 'CONFIRMED')
  if (!vevent.hasProperty('transp')) vevent.addPropertyWithValue('transp', 'TRANSPARENT')
}

const setRecurrence = (vevent, recurrence, data) => {
  if (recurrence === undefined) return // inchangée
  vevent.removeAllProperties('rrule')
  if (recurrence === null) return
  if (recurrence.custom && recurrence.rule) { vevent.addPropertyWithValue('rrule', ICAL.Recur.fromString(recurrence.rule)); return }
  const { start } = normalizeTimes(data)
  vevent.addPropertyWithValue('rrule', ICAL.Recur.fromString(buildRule(recurrence, { start, allDay: !!data.allDay })))
}

const newCalendar = () => new ICAL.Component(ICAL.parse(`BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:${PRODID}\nCALSCALE:GREGORIAN\n${VTIMEZONE}\nEND:VCALENDAR`))

export const createEvent = (data) => {
  validate(data)
  const uid = randomUUID()
  const cal = newCalendar()
  const vevent = new ICAL.Component('vevent')
  vevent.addPropertyWithValue('uid', uid)
  writeFields(vevent, data)
  setRecurrence(vevent, data.recurrence ?? null, data)
  stamp(vevent, { created: true })
  cal.addSubcomponent(vevent)
  return { uid, ics: cal.toString() }
}

const toIcs = (cal) => cal.toString()

/**
 * Modifie un évènement. `scope` : 'all' (toute la série), 'this' (une occurrence : `occurrence` = son début d'origine),
 * 'future' (cette occurrence et les suivantes : la série est coupée, comme le fait Nextcloud).
 * Renvoie le texte de la ressource modifiée et, pour 'future', la nouvelle ressource à créer.
 */
export const updateEvent = (ics, data, { scope = 'all', occurrence = null } = {}) => {
  validate(data)
  const { cal, master, overrides } = parseResource(ics)
  const previous = readFields(master, master)

  if (scope === 'all' || !master.hasProperty('rrule')) {
    writeFields(master, data, previous)
    setRecurrence(master, data.recurrence, data)
    stamp(master)
    return { ics: toIcs(cal) }
  }
  if (!occurrence) throw Object.assign(new Error('Occurrence manquante'), { statusCode: 400 })

  if (scope === 'this') {
    const existing = overrides.find((o) => localOf(o.getFirstPropertyValue('recurrence-id')) === occurrence)
    if (existing) cal.removeSubcomponent(existing)
    const vevent = new ICAL.Component('vevent')
    vevent.addPropertyWithValue('uid', master.getFirstPropertyValue('uid'))
    const recurrenceId = new ICAL.Property('recurrence-id', vevent)
    if (previous.allDay) recurrenceId.setValue(ICAL.Time.fromDateString(occurrence.slice(0, 10)))
    else { recurrenceId.setParameter('tzid', TZID); recurrenceId.setValue(ICAL.Time.fromString(occurrence)) }
    vevent.addProperty(recurrenceId)
    writeFields(vevent, data, previous)
    stamp(vevent, { created: true })
    cal.addSubcomponent(vevent)
    return { ics: toIcs(cal) }
  }

  if (scope !== 'future') throw Object.assign(new Error(`Portée inconnue : ${scope}`), { statusCode: 400 })
  const index = indexOfOccurrence(master, occurrence)
  if (index < 0) throw Object.assign(new Error('Occurrence introuvable'), { statusCode: 404 })
  if (index === 0) return updateEvent(ics, data, { scope: 'all' }) // rien avant : toute la série est concernée
  const masterUid = master.getFirstPropertyValue('uid')
  const oldRule = master.getFirstPropertyValue('rrule')

  // Nouvelle série : copie de la série d'origine, démarrant à l'occurrence modifiée.
  const newUid = randomUUID()
  const newCal = newCalendar()
  const created = new ICAL.Component(ICAL.parse(master.toString()))
  created.updatePropertyWithValue('uid', newUid)
  created.removeAllProperties('exdate')
  created.removeAllProperties('recurrence-id')
  writeFields(created, data, previous)
  if (data.recurrence === undefined) {
    const rule = ICAL.Recur.fromString(oldRule.toString())
    if (rule.count) rule.count = Math.max(1, rule.count - index) // les occurrences déjà passées ne comptent plus
    created.removeAllProperties('rrule'); created.addPropertyWithValue('rrule', rule)
  } else setRecurrence(created, data.recurrence, data)
  created.removeAllProperties('related-to')
  for (const id of [masterUid, ...siblingsOf(master)]) {
    const p = new ICAL.Property('related-to', created); p.setParameter('reltype', 'SIBLING'); p.setValue(id); created.addProperty(p)
  }
  stamp(created, { created: true })
  newCal.addSubcomponent(created)
  // Les exceptions situées à partir de l'occurrence suivent la nouvelle série ; les EXDATE aussi.
  for (const o of overrides) {
    if (localOf(o.getFirstPropertyValue('recurrence-id')) >= occurrence) {
      cal.removeSubcomponent(o)
      const moved = new ICAL.Component(ICAL.parse(o.toString()))
      moved.updatePropertyWithValue('uid', newUid)
      newCal.addSubcomponent(moved)
    }
  }
  for (const p of master.getAllProperties('exdate')) {
    const later = p.getValues().filter((v) => localOf(v) >= occurrence)
    for (const v of later) {
      const np = new ICAL.Property('exdate', created); np.setParameter('tzid', TZID); np.setValue(v); created.addProperty(np)
    }
  }

  // Ancienne série : s'arrête juste avant l'occurrence (UNTIL = début − 1 s, en UTC, comme Nextcloud).
  truncate(master, occurrence, previous.allDay)
  addSibling(master, newUid)
  stamp(master)
  return { ics: toIcs(cal), created: { uid: newUid, ics: toIcs(newCal) }, siblings: siblingsOf(master).filter((s) => s !== newUid) }
}

const truncate = (master, occurrence, allDay) => {
  const rule = master.getFirstPropertyValue('rrule')
  const next = ICAL.Recur.fromString(rule.toString())
  delete next.parts.COUNT; next.count = null
  next.until = allDay ? ICAL.Time.fromDateString(addDays(`${occurrence.slice(0, 10)}T00:00:00`, -1).slice(0, 10)) : ICAL.Time.fromString(utcMsToIcs(parisToUtcMs(occurrence) - 1000).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'))
  master.removeAllProperties('rrule'); master.addPropertyWithValue('rrule', next)
  for (const p of master.getAllProperties('exdate')) {
    const keep = p.getValues().filter((v) => localOf(v) < occurrence)
    master.removeProperty(p)
    for (const v of keep) { const np = new ICAL.Property('exdate', master); np.setParameter('tzid', TZID); np.setValue(v); master.addProperty(np) }
  }
}

const addSibling = (vevent, uid) => {
  if (siblingsOf(vevent).includes(uid)) return
  const p = new ICAL.Property('related-to', vevent); p.setParameter('reltype', 'SIBLING'); p.setValue(uid); vevent.addProperty(p)
}

/** Ajoute un lien SIBLING vers `uid` dans une ressource (les séries issues d'une même coupure se référencent entre elles). */
export const linkSibling = (ics, uid) => {
  const { cal, master } = parseResource(ics)
  if (master.getFirstPropertyValue('uid') === uid || siblingsOf(master).includes(uid)) return ics
  addSibling(master, uid)
  return toIcs(cal)
}

/** Supprime une occurrence ('this') ou celle-ci et les suivantes ('future'). Renvoie null si plus rien ne reste. */
export const deleteOccurrence = (ics, { scope, occurrence }) => {
  const { cal, master, overrides } = parseResource(ics)
  if (!master.hasProperty('rrule')) return null
  const index = indexOfOccurrence(master, occurrence)
  if (index < 0) throw Object.assign(new Error('Occurrence introuvable'), { statusCode: 404 })
  const allDay = master.getFirstPropertyValue('dtstart').isDate

  if (scope === 'future') {
    if (index === 0) return null
    truncate(master, occurrence, allDay)
    for (const o of overrides) if (localOf(o.getFirstPropertyValue('recurrence-id')) >= occurrence) cal.removeSubcomponent(o)
  } else {
    if (!master.getFirstPropertyValue('rrule').until && !master.getFirstPropertyValue('rrule').count) { /* série sans fin : jamais vide */ } else if (occurrencesBetween(master, { limit: 2 }).length === 1) return null
    for (const o of overrides) if (localOf(o.getFirstPropertyValue('recurrence-id')) === occurrence) cal.removeSubcomponent(o)
    const p = new ICAL.Property('exdate', master)
    if (allDay) p.setValue(ICAL.Time.fromDateString(occurrence.slice(0, 10)))
    else { p.setParameter('tzid', TZID); p.setValue(ICAL.Time.fromString(occurrence)) }
    master.addProperty(p)
  }
  stamp(master)
  return toIcs(cal)
}
