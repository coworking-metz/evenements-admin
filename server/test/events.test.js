import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { composeDescription, parseDescription } from '../src/eventFormat.js'
import { createEvent, deleteOccurrence, linkSibling, occurrencesInRange, parseResource, toApi, uidOf, updateEvent } from '../src/events.js'

const base = {
  title: 'Petit déjeuner 🥞', location: 'La Racine', allDay: false, start: '2026-12-03T09:00:00', end: '2026-12-03T10:00:00',
  images: ['https://example.org/a.jpg'], body: 'Un **café**.\n\n- un\n- deux', link: 'https://example.org/inscription', shufflePicturesOrder: true,
}

test('description : analyse comme le serveur de l’appli', () => {
  const d = parseDescription('https://x.org/a.png\n\nhttps://x.org/b?q=1&ext=.jpg\n\nTexte [lien](https://m.org) et **gras**\n\nhttps://btn.org/s/1\n\nhttps://autre.org\n\n<!-- { "shufflePicturesOrder": true } -->')
  assert.deepEqual(d.images, ['https://x.org/a.png', 'https://x.org/b?q=1&ext=.jpg'])
  assert.equal(d.link, 'https://btn.org/s/1')
  assert.deepEqual(d.extraLinks, ['https://autre.org'])
  assert.equal(d.body, 'Texte [lien](https://m.org) et **gras**')
  assert.deepEqual(d.config, { shufflePicturesOrder: true })
})

test('description : composer puis analyser redonne la même chose', () => {
  const parsed = parseDescription(composeDescription({ images: ['https://x.org/a'], body: 'Hello', link: 'https://l.org', config: { shufflePicturesOrder: true } }))
  assert.deepEqual(parsed.images, ['https://x.org/a?ext=.png']) // extension ajoutée pour être reconnue comme image
  assert.equal(parsed.link, 'https://l.org')
  assert.equal(parsed.body, 'Hello')
})

test('création : ICS valide, relu à l’identique', () => {
  const { uid, ics } = createEvent(base)
  assert.match(ics, /DTSTART;TZID=Europe\/Paris:20261203T090000/)
  assert.match(ics, /BEGIN:VTIMEZONE/)
  const api = toApi(ics, { now: '2026-11-30T00:00:00' })
  assert.equal(api.uid, uid)
  assert.equal(api.title, base.title)
  assert.equal(api.body, base.body)
  assert.equal(api.link, base.link)
  assert.deepEqual(api.images, base.images)
  assert.equal(api.shufflePicturesOrder, true)
  assert.equal(api.nextStart, '2026-12-03T09:00:00')
})

test('création : récurrence « premier jeudi du mois » jusqu’à une date', () => {
  const { ics } = createEvent({ ...base, recurrence: { freq: 'MONTHLY', interval: 1, byDay: ['TH'], bySetPos: 1, until: '2027-02-28' } })
  assert.match(ics, /RRULE:FREQ=MONTHLY;BYDAY=TH;BYSETPOS=1;UNTIL=20270228T225959Z/)
  const api = toApi(ics, { now: '2026-11-30T00:00:00' })
  assert.deepEqual(api.upcoming.map((o) => o.start.slice(0, 10)), ['2026-12-03', '2027-01-07', '2027-02-04'])
  assert.equal(api.recurrence.until, '2027-02-04')
})

test('évènement sur la journée', () => {
  const { ics } = createEvent({ ...base, allDay: true, start: '2026-12-24', end: '2026-12-25' })
  assert.match(ics, /DTSTART;VALUE=DATE:20261224/)
  assert.match(ics, /DTEND;VALUE=DATE:20261226/)
  const api = toApi(ics)
  assert.equal(api.allDay, true)
  assert.equal(api.end, '2026-12-25')
})

test('titre obligatoire, fin après le début', () => {
  assert.throws(() => createEvent({ ...base, title: ' ' }), /titre/)
  assert.throws(() => createEvent({ ...base, end: '2026-12-03T08:00:00' }), /fin/)
})

const weekly = () => createEvent({ ...base, start: '2026-12-01T13:30:00', end: '2026-12-01T13:45:00', images: [], link: null, shufflePicturesOrder: false, recurrence: { freq: 'WEEKLY', interval: 2, byDay: ['TU'] } })

test('une occurrence : exception RECURRENCE-ID, la série ne change pas', () => {
  const { ics } = weekly()
  const out = updateEvent(ics, { ...base, title: 'Nettoyage exceptionnel', start: '2026-12-15T14:00:00', end: '2026-12-15T14:30:00', images: [], link: null }, { scope: 'this', occurrence: '2026-12-15T13:30:00' }).ics
  assert.match(out, /RECURRENCE-ID;TZID=Europe\/Paris:20261215T133000/)
  const api = toApi(out, { occurrence: '2026-12-15T13:30:00' })
  assert.equal(api.title, 'Nettoyage exceptionnel')
  assert.equal(api.isOverride, true)
  assert.equal(toApi(out).title, base.title)
})

test('une occurrence : suppression = EXDATE', () => {
  const out = deleteOccurrence(weekly().ics, { scope: 'this', occurrence: '2026-12-15T13:30:00' })
  assert.match(out, /EXDATE;TZID=Europe\/Paris:20261215T133000/)
  assert.deepEqual(toApi(out, { now: '2026-12-01T00:00:00' }).upcoming.slice(0, 3).map((o) => o.start.slice(0, 10)), ['2026-12-01', '2026-12-29', '2027-01-12'])
})

test('cette occurrence et les suivantes : coupe la série comme Nextcloud', () => {
  const { ics, uid } = weekly()
  const res = updateEvent(ics, { ...base, title: 'Nouveau nom', start: '2026-12-29T13:30:00', end: '2026-12-29T13:45:00', images: [], link: null }, { scope: 'future', occurrence: '2026-12-29T13:30:00' })
  assert.match(res.ics, /UNTIL=20261229T122959Z/)
  const created = toApi(res.created.ics, { now: '2026-12-01T00:00:00' })
  assert.equal(created.title, 'Nouveau nom')
  assert.equal(created.nextStart, '2026-12-29T13:30:00')
  assert.deepEqual(created.siblings, [uid])
  assert.equal(toApi(res.ics, { now: '2026-12-01T00:00:00' }).upcoming.at(-1).start, '2026-12-15T13:30:00')
  assert.match(linkSibling(res.ics, res.created.uid), new RegExp(`RELATED-TO;RELTYPE=SIBLING:${res.created.uid}`))
})

test('suppression de cette occurrence et des suivantes', () => {
  const out = deleteOccurrence(weekly().ics, { scope: 'future', occurrence: '2026-12-29T13:30:00' })
  assert.equal(toApi(out, { now: '2026-12-01T00:00:00' }).upcoming.at(-1).start, '2026-12-15T13:30:00')
  assert.equal(deleteOccurrence(weekly().ics, { scope: 'future', occurrence: '2026-12-01T13:30:00' }), null)
})

test('calendrier réel : les 16 évènements se lisent et se réécrivent sans perte', () => {
  const ics = readFileSync(new URL('./fixtures/sample.ics', import.meta.url), 'utf8')
  const { cal } = parseResource(ics)
  const vevents = cal.getAllSubcomponents('vevent')
  assert.equal(vevents.length, 16)
  // Chaque VEVENT, isolé dans sa propre ressource, est relu et peut être modifié sans perdre RELATED-TO / TRANSP.
  const seen = new Set()
  for (const v of vevents) {
    if (v.hasProperty('recurrence-id')) continue
    const resource = `BEGIN:VCALENDAR\nVERSION:2.0\n${cal.getFirstSubcomponent('vtimezone').toString()}\n${v.toString()}\nEND:VCALENDAR`
    const api = toApi(resource, { now: '2026-11-30T00:00:00' })
    seen.add(api.uid)
    assert.ok(api.title)
    const rewritten = updateEvent(resource, { ...api, recurrence: undefined }).ics
    const again = toApi(rewritten, { now: '2026-11-30T00:00:00' })
    assert.equal(again.body, api.body)
    assert.deepEqual(again.images, api.images)
    assert.equal(again.link, api.link)
    assert.deepEqual(again.siblings, api.siblings)
    assert.equal(again.start, api.start)
    assert.equal(uidOf(rewritten), api.uid)
  }
  assert.ok(seen.size >= 12)
})

test('vue calendrier : occurrences d’une période, exceptions et suppressions appliquées', () => {
  let { ics } = weekly() // tous les 15 jours le mardi à 13:30, à partir du 1er décembre 2026
  ics = updateEvent(ics, { ...base, title: 'Déplacé', start: '2026-12-17T10:00:00', end: '2026-12-17T11:00:00', images: [], link: null }, { scope: 'this', occurrence: '2026-12-15T13:30:00' }).ics
  ics = deleteOccurrence(ics, { scope: 'this', occurrence: '2026-12-29T13:30:00' })
  const days = (r) => occurrencesInRange(ics, r).map((o) => `${o.start.slice(0, 10)}${o.override ? '*' : ''}`)
  assert.deepEqual(days({ from: '2026-12-01', to: '2027-01-31' }), ['2026-12-01', '2026-12-17*', '2027-01-12', '2027-01-26'])
  assert.deepEqual(days({ from: '2026-12-16', to: '2026-12-20' }), ['2026-12-17*'])
  assert.equal(occurrencesInRange(ics, { from: '2026-12-01', to: '2026-12-02' })[0].occurrence, '2026-12-01T13:30:00')
})

test('vue calendrier : évènement sur plusieurs jours et fin à minuit', () => {
  const multi = createEvent({ ...base, allDay: true, start: '2026-12-24', end: '2026-12-26' }).ics
  assert.equal(occurrencesInRange(multi, { from: '2026-12-25', to: '2026-12-31' })[0].lastDay, '2026-12-26')
  assert.equal(occurrencesInRange(multi, { from: '2026-12-27', to: '2026-12-31' }).length, 0)
  const night = createEvent({ ...base, start: '2026-12-31T20:00:00', end: '2027-01-01T00:00:00' }).ics
  assert.equal(occurrencesInRange(night, { from: '2027-01-01', to: '2027-01-31' }).length, 0)
  assert.equal(occurrencesInRange(night, { from: '2026-12-31', to: '2026-12-31' })[0].occurrence, null)
})
