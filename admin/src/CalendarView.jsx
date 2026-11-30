import { useEffect, useMemo, useState } from 'react'
import { api } from './api.js'
import { formatDay, formatTime } from './dates.js'
import ViewSwitch from './ViewSwitch.jsx'

const WEEKDAYS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.']
const MAX_CHIPS = 3
const pad = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const utc = (day) => new Date(`${day}T00:00:00Z`)
const addDays = (day, n) => iso(new Date(utc(day).getTime() + n * 86_400_000))
const todayParis = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date())
const monthLabel = (month) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(utc(`${month}-01`))
const shiftMonth = (month, n) => { const d = utc(`${month}-01`); d.setUTCMonth(d.getUTCMonth() + n); return iso(d).slice(0, 7) }

/** Semaines (lundi → dimanche) qui couvrent le mois. */
const weeksOf = (month) => {
  const first = utc(`${month}-01`)
  const offset = (first.getUTCDay() + 6) % 7
  const start = addDays(iso(first), -offset)
  const last = new Date(first); last.setUTCMonth(last.getUTCMonth() + 1); last.setUTCDate(0)
  const count = Math.ceil((offset + last.getUTCDate()) / 7)
  return Array.from({ length: count }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)))
}

// Les visuels Nextcloud (aperçu public) sont servis à 1600 px : pour une vignette de 22 px on demande 96 px.
const thumbUrl = (url) => {
  if (!url?.includes('/apps/files_sharing/publicpreview/')) return url
  try { const u = new URL(url); u.searchParams.set('x', '96'); u.searchParams.set('y', '96'); return u.toString().replace(/([?&])ext=\.jpg$/, '$1ext=.jpg') } catch { return url }
}

const useNarrow = (query = '(max-width: 700px)') => {
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return narrow
}

const hrefOf = (o) => `#/event/${o.uid}${o.occurrence ? `?occurrence=${encodeURIComponent(o.occurrence)}` : ''}`

export default function CalendarView({ month: requested, info }) {
  const today = todayParis()
  const month = /^\d{4}-\d{2}$/.test(requested ?? '') ? requested : today.slice(0, 7)
  const weeks = useMemo(() => weeksOf(month), [month])
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(null)
  const narrow = useNarrow()
  const [selected, setSelected] = useState(null)
  const from = weeks[0][0]
  const to = weeks.at(-1)[6]

  useEffect(() => {
    sessionStorage.setItem('events-admin-back', `#/calendar?month=${month}`)
    setItems(null); setError(''); setExpanded(null)
    setSelected(today.slice(0, 7) === month ? today : `${month}-01`)
    let cancelled = false
    api('/occurrences', { query: { from, to } }).then((r) => !cancelled && setItems(r)).catch((e) => !cancelled && setError(e.message))
    return () => { cancelled = true }
  }, [month, from, to]) // eslint-disable-line react-hooks/exhaustive-deps

  const byDay = useMemo(() => {
    const map = new Map()
    for (const o of items ?? []) {
      for (let day = o.start.slice(0, 10) < from ? from : o.start.slice(0, 10); day <= o.lastDay && day <= to; day = addDays(day, 1)) {
        map.set(day, [...(map.get(day) ?? []), o])
      }
    }
    return map
  }, [items, from, to])

  const go = (m) => { window.location.hash = `#/calendar?month=${m}` }
  const nextcloud = info?.nextcloudCalendarUrl && `${info.nextcloudCalendarUrl}/dayGridMonth/${month}-01`

  return (
    <>
      <div className="toolbar">
        <h1>Évènements</h1>
        <span className="grow" />
        <a className="btn primary" href="#/new">+ Nouvel évènement</a>
      </div>
      <div className="toolbar">
        <ViewSwitch current="calendar" nextcloudUrl={nextcloud} />
        <span className="grow" />
        <div className="month-nav">
          <button className="btn" onClick={() => go(shiftMonth(month, -1))} aria-label="Mois précédent">‹</button>
          <strong className="month-title" aria-live="polite">{monthLabel(month)}</strong>
          <button className="btn" onClick={() => go(shiftMonth(month, 1))} aria-label="Mois suivant">›</button>
          <button className="btn" onClick={() => go(today.slice(0, 7))} disabled={month === today.slice(0, 7)}>Aujourd’hui</button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="month-scroll"><div className={`month ${items ? '' : 'loading'}`} role="grid" aria-label={monthLabel(month)}>
        {WEEKDAYS.map((d) => <div key={d} className="weekday" role="columnheader">{d}</div>)}
        {weeks.flat().map((day) => {
          const all = byDay.get(day) ?? []
          const cls = `day ${day.slice(0, 7) === month ? '' : 'other'} ${day === today ? 'today' : ''} ${narrow && day === selected ? 'selected' : ''}`
          if (narrow) {
            return (
              <button key={day} type="button" role="gridcell" className={cls} aria-label={`${formatDay(`${day}T00:00`)}${all.length ? `, ${all.length} évènement${all.length > 1 ? 's' : ''}` : ''}`} aria-pressed={day === selected} onClick={() => setSelected(day)}>
                <span className="day-num">{Number(day.slice(8))}</span>
                <span className="day-dots" aria-hidden="true">
                  {all.slice(0, 3).map((o) => <i key={`${o.uid}-${o.occurrence ?? o.start}`} className={`dot ${o.allDay || o.start.slice(0, 10) !== day ? 'allday' : ''}`} style={o.image ? { backgroundImage: `url("${thumbUrl(o.image)}")` } : undefined} />)}
                  {all.length > 3 && <b>+{all.length - 3}</b>}
                </span>
              </button>
            )
          }
          const shown = expanded === day ? all : all.slice(0, MAX_CHIPS)
          return (
            <div key={day} role="gridcell" className={cls}>
              <div className="day-head">
                <span className="day-num">{Number(day.slice(8))}</span>
                <a className="day-add" href={`#/new?date=${day}`} aria-label={`Ajouter un évènement le ${day}`} title="Ajouter un évènement">+</a>
              </div>
              <ul className="chips-list">
                {shown.map((o) => (
                  <li key={`${o.uid}-${o.occurrence ?? o.start}`}>
                    <a className={`chip ${o.override ? 'override' : ''} ${o.allDay || o.start.slice(0, 10) !== day ? 'allday' : ''}`} href={hrefOf(o)} title={`${o.title}${o.location ? ` — ${o.location}` : ''}`}>
                      {o.image ? <img className="chip-thumb" src={thumbUrl(o.image)} alt="" loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} /> : <span className="chip-thumb empty" aria-hidden="true" />}
                      {!o.allDay && o.start.slice(0, 10) === day && <span className="chip-time">{formatTime(o.start)}</span>}
                      <span className="chip-title">{o.recurring && '↻ '}{o.title}</span>
                    </a>
                  </li>
                ))}
              </ul>
              {all.length > MAX_CHIPS && <button className="link more" onClick={() => setExpanded(expanded === day ? null : day)}>{expanded === day ? 'Réduire' : `+ ${all.length - MAX_CHIPS} autre${all.length - MAX_CHIPS > 1 ? 's' : ''}`}</button>}
            </div>
          )
        })}
      </div></div>
      {narrow && selected && (
        <section className="agenda" aria-live="polite" aria-label="Évènements du jour sélectionné">
          <div className="agenda-head">
            <h2>{formatDay(`${selected}T00:00`)}</h2>
            <a className="btn small" href={`#/new?date=${selected}`}>+ Ajouter</a>
          </div>
          {!items && <p className="muted">Chargement…</p>}
          {items && !(byDay.get(selected) ?? []).length && <p className="muted">Aucun évènement ce jour-là.</p>}
          <ul className="cards">
            {(byDay.get(selected) ?? []).map((o) => (
              <li key={`${o.uid}-${o.occurrence ?? o.start}`}>
                <a className="card" href={hrefOf(o)}>
                  <span className="thumb" style={o.image ? { backgroundImage: `url("${thumbUrl(o.image)}")` } : undefined} aria-hidden="true" />
                  <span className="card-body">
                    <strong>{o.title}</strong>
                    <span>{o.allDay || o.start.slice(0, 10) !== selected ? 'Toute la journée' : `${formatTime(o.start)} – ${formatTime(o.end)}`}</span>
                    {o.recurring && <span className="badge">↻ Récurrent</span>}
                    {o.location && <span className="muted">📍 {o.location}</span>}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
