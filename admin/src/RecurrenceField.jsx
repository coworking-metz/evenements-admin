import { DAY_LABEL, WEEK_ORDER, describeRecurrence, formatShort, nthWeekday, weekdayCode } from './dates.js'

const MODES = [['none', 'Ne se répète pas'], ['DAILY', 'Tous les jours'], ['WEEKLY', 'Toutes les semaines'], ['MONTHLY_DAY', 'Tous les mois (même jour)'], ['MONTHLY_NTH', 'Tous les mois (même jour de la semaine)'], ['YEARLY', 'Tous les ans']]

const modeOf = (r) => (!r ? 'none' : r.freq === 'MONTHLY' ? (r.bySetPos ? 'MONTHLY_NTH' : 'MONTHLY_DAY') : r.freq)

export default function RecurrenceField({ value, start, onChange }) {
  if (value?.custom) {
    return (
      <div className="field">
        <p>{describeRecurrence(value)} <code>{value.rule}</code></p>
        <p className="muted">Cette règle avancée est conservée telle quelle. <button type="button" className="link" onClick={() => onChange(null)}>La supprimer</button></p>
      </div>
    )
  }
  const mode = modeOf(value)
  const startDay = start.slice(0, 10)
  const set = (patch) => onChange({ interval: 1, byDay: [], bySetPos: null, byMonthDay: null, until: null, count: null, ...value, ...patch })

  const changeMode = (m) => {
    if (m === 'none') return onChange(null)
    const keepEnd = { until: value?.until ?? null }
    if (m === 'WEEKLY') return onChange({ freq: 'WEEKLY', interval: 1, byDay: [weekdayCode(start)], ...keepEnd })
    if (m === 'MONTHLY_NTH') return onChange({ freq: 'MONTHLY', interval: 1, byDay: [weekdayCode(start)], bySetPos: nthWeekday(start), ...keepEnd })
    return onChange({ freq: m === 'MONTHLY_DAY' ? 'MONTHLY' : m, interval: 1, byDay: [], bySetPos: null, ...keepEnd })
  }
  const unit = { DAILY: 'jour(s)', WEEKLY: 'semaine(s)', MONTHLY_DAY: 'mois', MONTHLY_NTH: 'mois', YEARLY: 'an(s)' }[mode]

  return (
    <div className="field recurrence">
      <select value={mode} onChange={(e) => changeMode(e.target.value)} aria-label="Récurrence">
        {MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      {value && (
        <>
          <label className="inline">Tous les <input type="number" min="1" max="52" value={value.interval} onChange={(e) => set({ interval: Math.max(1, Number(e.target.value) || 1) })} /> {unit}</label>
          {mode === 'WEEKLY' && (
            <div className="chips" role="group" aria-label="Jours">
              {WEEK_ORDER.map((d) => {
                const on = value.byDay.includes(d)
                return <button type="button" key={d} aria-pressed={on} className={on ? 'on' : ''} onClick={() => { const next = on ? value.byDay.filter((x) => x !== d) : [...value.byDay, d]; if (next.length) set({ byDay: next }) }}>{DAY_LABEL[d]}</button>
              })}
            </div>
          )}
          {mode === 'MONTHLY_NTH' && <p className="muted">Le {value.bySetPos === -1 ? 'dernier' : `${value.bySetPos}ᵉ`} {DAY_LABEL[value.byDay[0]]} du mois.</p>}
          <label className="inline">Jusqu’au <input type="date" min={startDay} value={value.until ?? ''} onChange={(e) => set({ until: e.target.value || null, count: null })} /> {value.until ? <button type="button" className="link" onClick={() => set({ until: null })}>sans fin</button> : <span className="muted">(sans fin)</span>}</label>
          <p className="muted">{describeRecurrence(value)}</p>
          {value.until && value.until < startDay && <p className="error">La fin précède le premier jour ({formatShort(`${startDay}T00:00`)}).</p>}
        </>
      )}
    </div>
  )
}
