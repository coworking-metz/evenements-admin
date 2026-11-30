// Bascule Liste / Calendrier + lien vers le calendrier dans Nextcloud (absent en mode local).
export default function ViewSwitch({ current, nextcloudUrl }) {
  return (
    <div className="view-switch">
      <div className="tabs" role="tablist" aria-label="Affichage">
        <a role="tab" aria-selected={current === 'list'} className={current === 'list' ? 'active' : ''} href="#/">Liste</a>
        <a role="tab" aria-selected={current === 'calendar'} className={current === 'calendar' ? 'active' : ''} href="#/calendar">Calendrier</a>
      </div>
      {nextcloudUrl && <a className="btn" href={nextcloudUrl} target="_blank" rel="noopener noreferrer">Ouvrir dans Nextcloud ↗</a>}
    </div>
  )
}
