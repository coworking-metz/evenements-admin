import { useEffect, useMemo, useState } from 'react'
import { api } from './api.js'
import { describeRecurrence, formatWhen } from './dates.js'
import ViewSwitch from './ViewSwitch.jsx'

const TABS = [['upcoming', 'À venir'], ['past', 'Passés'], ['all', 'Tous']]
const now = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 19) // approximation suffisante pour trier (Paris ≈ UTC+1/+2)

export default function EventList({ info }) {
  const [events, setEvents] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('upcoming')
  const [search, setSearch] = useState('')

  useEffect(() => { sessionStorage.setItem('events-admin-back', '#/'); api('/events').then(setEvents).catch((e) => setError(e.message)) }, [])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    const today = now()
    const isUpcoming = (e) => !!e.nextStart
    return (events ?? [])
      .filter((e) => (tab === 'all' ? true : tab === 'upcoming' ? isUpcoming(e) : !isUpcoming(e)))
      .filter((e) => !q || `${e.title} ${e.location}`.toLowerCase().includes(q))
      .sort((a, b) => (tab === 'past' ? (b.lastStart ?? '').localeCompare(a.lastStart ?? '') : (a.nextStart ?? a.lastStart ?? '').localeCompare(b.nextStart ?? b.lastStart ?? '')))
      .map((e) => ({ ...e, today }))
  }, [events, tab, search])

  return (
    <>
      <div className="toolbar">
        <h1>Évènements</h1>
        <span className="grow" />
        <a className="btn primary" href="#/new">+ Nouvel évènement</a>
      </div>
      <div className="toolbar">
        <ViewSwitch current="list" nextcloudUrl={info?.nextcloudCalendarUrl} />
      </div>
      <div className="toolbar">
        <div className="tabs" role="tablist">
          {TABS.map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>)}
        </div>
        <input className="search" type="search" placeholder="Rechercher…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <p className="error">{error}</p>}
      {!events && !error && <p className="muted">Chargement…</p>}
      {events && !shown.length && <p className="muted">Aucun évènement.</p>}
      <ul className="cards">
        {shown.map((e) => {
          const when = e.nextStart ? { start: e.nextStart, end: e.nextEnd ?? e.nextStart, allDay: e.allDay } : { start: e.start, end: e.end, allDay: e.allDay }
          return (
            <li key={e.uid}>
              <a className="card" href={`#/event/${e.uid}`}>
                <span className="thumb" style={e.image ? { backgroundImage: `url("${e.image}")` } : undefined} aria-hidden="true" />
                <span className="card-body">
                  <strong>{e.title}</strong>
                  <span>{formatWhen(when)}</span>
                  {e.recurrence && <span className="badge">↻ {describeRecurrence(e.recurrence)}</span>}
                  {e.nextIsOverride && <span className="badge modified">Prochaine date modifiée</span>}
                  {e.location && <span className="muted">📍 {e.location}</span>}
                </span>
              </a>
            </li>
          )
        })}
      </ul>
    </>
  )
}
