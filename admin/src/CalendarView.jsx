import { useEffect, useMemo, useState } from 'react'
import { api } from './api.js'
import { formatTime } from './dates.js'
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

const hrefOf = (o) => `#/event/${o.uid}${o.occurrence ? `?occurrence=${encodeURIComponent(o.occurrence)}` : ''}`

export default function CalendarView({ month: requested, info }) {
  const today = todayParis()
  const month = /^\d{4}-\d{2}$/.test(requested ?? '') ? requested : today.slice(0, 7)
  const weeks = useMemo(() => weeksOf(month), [month])
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(null)
  const from = weeks[0][0]
  const to = weeks.at(-1)[6]

  useEffect(() => {
    sessionStorage.setItem('events-admin-back', `#/calendar?month=${month}`)
    setItems(null); setError(''); setExpanded(null)
    let cancelled = false
    api('/occurrences', { query: { from, to } }).then((r) => !cancelled && setItems(r)).catch((e) => !cancelled && setError(e.message))
    return () => { cancelled = true }
  }, [month, from, to])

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
          const shown = expanded === day ? all : all.slice(0, MAX_CHIPS)
          return (
            <div key={day} role="gridcell" className={`day ${day.slice(0, 7) === month ? '' : 'other'} ${day === today ? 'today' : ''}`}>
              <div className="day-head">
                <span className="day-num">{Number(day.slice(8))}</span>
                <a className="day-add" href={`#/new?date=${day}`} aria-label={`Ajouter un évènement le ${day}`} title="Ajouter un évènement">+</a>
              </div>
              <ul className="chips-list">
                {shown.map((o) => (
                  <li key={`${o.uid}-${o.occurrence ?? o.start}`}>
                    <a className={`chip ${o.override ? 'override' : ''} ${o.allDay || o.start.slice(0, 10) !== day ? 'allday' : ''}`} href={hrefOf(o)} title={`${o.title}${o.location ? ` — ${o.location}` : ''}`}>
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
    </>
  )
}
