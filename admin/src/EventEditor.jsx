import { useEffect, useMemo, useState } from 'react'
import { api } from './api.js'
import { describeRecurrence, diff, formatShort, formatTime, formatWhen, fromInput, shift, toInput } from './dates.js'
import ImagesField from './ImagesField.jsx'
import RecurrenceField from './RecurrenceField.jsx'
import RichText from './RichText.jsx'

const nextHour = () => {
  const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1)
  const pad = (n) => String(n).padStart(2, '0')
  const fmt = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:00:00`
  const end = new Date(d.getTime() + 3_600_000)
  return { start: fmt(d), end: fmt(end) }
}

const BLANK = (date) => ({ title: '', location: '', allDay: false, ...(/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? { start: `${date}T09:00:00`, end: `${date}T10:00:00` } : nextHour()), images: [], body: '', link: '', shufflePicturesOrder: false, recurrence: null, extraLinks: [], config: {} })

const draftOf = (e) => ({
  title: e.title, location: e.location, allDay: e.allDay, start: e.start, end: e.end, images: e.images, body: e.body, link: e.link ?? '',
  shufflePicturesOrder: e.shufflePicturesOrder, recurrence: e.recurrence, extraLinks: e.extraLinks, config: e.config,
})

const SCOPES = [['this', 'Cette occurrence uniquement'], ['future', 'Cette occurrence et les suivantes'], ['all', 'Toute la série']]

function ScopeDialog({ title, verb, busy, onPick, onCancel }) {
  const [scope, setScope] = useState('this')
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="dialog">
        <h2>{title}</h2>
        {SCOPES.map(([key, label]) => <label key={key} className="radio"><input type="radio" name="scope" checked={scope === key} onChange={() => setScope(key)} /> {label}</label>)}
        <div className="actions">
          <button className="btn" onClick={onCancel} disabled={busy}>Annuler</button>
          <button className={`btn ${verb === 'Supprimer' ? 'danger' : 'primary'}`} onClick={() => onPick(scope)} disabled={busy}>{busy ? '…' : verb}</button>
        </div>
      </div>
    </div>
  )
}

const goBack = () => { window.location.hash = sessionStorage.getItem('events-admin-back') || '#/' }

export default function EventEditor({ uid, occurrence: initialOccurrence = null, date = null, info = null }) {
  const [event, setEvent] = useState(null) // évènement chargé (série, ou occurrence)
  const [draft, setDraft] = useState(uid ? null : BLANK(date))
  const [occurrence, setOccurrence] = useState(null)
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState(null) // 'save' | 'delete'
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)

  const load = async (occ) => {
    try {
      const e = await api(`/events/${uid}`, { query: { occurrence: occ } })
      // Un évènement récurrent s'ouvre sur sa prochaine occurrence.
      if (!occ && e.recurrence && e.upcoming[0]) return load(e.upcoming[0].start)
      setEvent(e); setDraft(draftOf(e)); setOccurrence(occ); setDirty(false)
    } catch (err) { setError(err.message) }
  }
  useEffect(() => { if (uid) load(initialOccurrence) }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!dirty) return undefined
    const warn = (e) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const set = (patch) => { setDraft((d) => ({ ...d, ...patch })); setDirty(true) }
  const isSeries = !!(event && (event.recurrence || event.isOverride))
  const preview = useMemo(() => draft && ({ ...draft, cover: draft.images[0] }), [draft])

  if (error && !draft) return <p className="error">{error} <a href="#/">Retour</a></p>
  if (!draft) return <p className="muted">Chargement…</p>

  const setStart = (value) => {
    const start = fromInput(value, draft.allDay)
    const length = Math.max(0, diff(draft.end, draft.start))
    set({ start, end: shift(start, length) })
  }
  const setAllDay = (allDay) => {
    const day = draft.start.slice(0, 10)
    set(allDay ? { allDay, start: day, end: draft.end.slice(0, 10) } : { allDay, start: `${day}T09:00:00`, end: `${draft.end.slice(0, 10)}T10:00:00` })
  }

  const payload = (scope) => {
    const body = { ...draft, link: draft.link.trim() || null, etag: event?.etag }
    if (scope === 'all' && event?.recurrence && occurrence) {
      // On édite une occurrence mais on modifie la série : le décalage éventuel s'applique au premier jour de la série.
      const start = shift(event.seriesStart, diff(draft.start, event.start))
      return { ...body, start, end: shift(start, diff(draft.end, draft.start)) }
    }
    if (scope === 'this') delete body.recurrence
    return body
  }

  const save = async (scope = 'all') => {
    setBusy(true); setError('')
    try {
      if (!uid) await api('/events', { method: 'POST', body: payload('all') })
      else await api(`/events/${uid}`, { method: 'PUT', body: payload(scope), query: { scope, occurrence: scope === 'all' ? null : occurrence } })
      setDirty(false)
      goBack()
    } catch (e) { setError(e.message); setDialog(null) } finally { setBusy(false) }
  }
  const remove = async (scope = 'all') => {
    setBusy(true); setError('')
    try {
      await api(`/events/${uid}`, { method: 'DELETE', query: { scope, occurrence: scope === 'all' ? null : occurrence, etag: event.etag } })
      setDirty(false)
      goBack()
    } catch (e) { setError(e.message); setDialog(null) } finally { setBusy(false) }
  }

  const onSubmit = (e) => {
    e.preventDefault()
    if (draft.recurrence?.until && draft.recurrence.until < draft.start.slice(0, 10)) { setError('La fin de la récurrence précède le début.'); return }
    if (draft.end < draft.start) { setError('La fin précède le début.'); return }
    if (isSeries) setDialog('save')
    else save('all')
  }

  return (
    <form className="editor" onSubmit={onSubmit}>
      <div className="toolbar editor-head">
        <a href={sessionStorage.getItem('events-admin-back') || '#/'} className="btn">← Évènements</a>
        <h1>{uid ? 'Modifier l’évènement' : 'Nouvel évènement'}</h1>
        <span className="grow" />
        <div className="actions-bar">
          {info?.nextcloudCalendarUrl && <a className="btn secondary-action" href={`${info.nextcloudCalendarUrl}/dayGridMonth/${draft.start.slice(0, 10)}`} target="_blank" rel="noopener noreferrer">Voir dans Nextcloud ↗</a>}
          {uid && <button type="button" className="btn danger" onClick={() => (isSeries ? setDialog('delete') : window.confirm(`Supprimer « ${draft.title} » ?`) && remove('all'))}>Supprimer</button>}
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="columns">
        <div className="col-main">
          {event?.recurrence && (
            <label className="field">Occurrence modifiée
              <select value={occurrence ?? ''} onChange={(e) => { if (!dirty || window.confirm('Abandonner les modifications en cours ?')) load(e.target.value) }}>
                {[...new Map([...(occurrence ? [{ start: occurrence, end: occurrence }] : []), ...event.upcoming].map((o) => [o.start, o])).values()].sort((a, b) => a.start.localeCompare(b.start)).map((o) => <option key={o.start} value={o.start}>{formatShort(o.start)}{event.allDay ? '' : ` · ${formatTime(o.start)}`}</option>)}
              </select>
              <small className="muted">{describeRecurrence(event.recurrence)}. Au moment d’enregistrer, vous choisirez de modifier cette date, les suivantes ou toute la série.</small>
            </label>
          )}
          {event?.isOverride && <p className="muted">Cette occurrence a déjà été modifiée individuellement.</p>}

          <label className="field">Titre
            <input value={draft.title} onChange={(e) => set({ title: e.target.value })} required maxLength={200} placeholder="Petit déjeuner 🥞" />
          </label>

          <fieldset className="field">
            <legend>Quand</legend>
            <label className="inline"><input type="checkbox" checked={draft.allDay} onChange={(e) => setAllDay(e.target.checked)} /> Toute la journée</label>
            <div className="dates">
              <label>Début<input type={draft.allDay ? 'date' : 'datetime-local'} value={toInput(draft.start, draft.allDay)} onChange={(e) => e.target.value && setStart(e.target.value)} required /></label>
              <label>Fin<input type={draft.allDay ? 'date' : 'datetime-local'} min={toInput(draft.start, draft.allDay)} value={toInput(draft.end, draft.allDay)} onChange={(e) => e.target.value && set({ end: fromInput(e.target.value, draft.allDay) })} required /></label>
            </div>
            {!event?.isOverride && <RecurrenceField value={draft.recurrence} start={draft.start} onChange={(recurrence) => set({ recurrence })} />}
          </fieldset>

          <label className="field">Lieu
            <input value={draft.location} onChange={(e) => set({ location: e.target.value })} placeholder="La Racine ou la terrasse selon la météo" />
          </label>

          <div className="field"><span className="label">Visuels</span>
            <ImagesField images={draft.images} onChange={(images) => set({ images })} />
            <label className="inline"><input type="checkbox" checked={draft.shufflePicturesOrder} onChange={(e) => set({ shufflePicturesOrder: e.target.checked })} /> Afficher les visuels dans un ordre aléatoire</label>
          </div>

          <div className="field"><span className="label">Description</span>
            <RichText key={`${occurrence}-${event?.etag}`} value={draft.body} onChange={(body) => set({ body })} />
          </div>

          <label className="field">Lien du bouton « Consulter »
            <input type="url" value={draft.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://…" />
            <small className="muted">Optionnel : adresse ouverte par le bouton dans l’appli.</small>
          </label>
          {!!draft.extraLinks?.length && <p className="muted">Autres liens conservés (non affichés par l’appli) : {draft.extraLinks.join(', ')}</p>}
        </div>

        <aside className="col-side" aria-label="Aperçu">
          <h2>Aperçu</h2>
          <div className="preview">
            {preview.cover ? <img src={preview.cover} alt="" /> : <div className="no-cover">Pas de visuel</div>}
            <div className="preview-body">
              <strong>{draft.title || 'Titre de l’évènement'}</strong>
              <span>{formatWhen({ start: draft.start, end: draft.end, allDay: draft.allDay })}</span>
              {draft.recurrence && <span className="badge">↻ {describeRecurrence(draft.recurrence)}</span>}
              {draft.location && <span className="muted">📍 {draft.location}</span>}
              {draft.link && <span className="btn small">Consulter</span>}
              {draft.images.length > 1 && <span className="muted">{draft.images.length} visuels{draft.shufflePicturesOrder ? ' · ordre aléatoire' : ''}</span>}
            </div>
          </div>
        </aside>
      </div>

      {dialog === 'save' && <ScopeDialog title="Appliquer les modifications à…" verb="Enregistrer" busy={busy} onCancel={() => setDialog(null)} onPick={save} />}
      {dialog === 'delete' && <ScopeDialog title="Supprimer…" verb="Supprimer" busy={busy} onCancel={() => setDialog(null)} onPick={remove} />}
    </form>
  )
}
