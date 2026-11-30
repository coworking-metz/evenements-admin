import { useCallback, useEffect, useState } from 'react'
import { api, setPassword, setUnauthorizedHandler } from './api.js'
import CalendarView from './CalendarView.jsx'
import EventEditor from './EventEditor.jsx'
import EventList from './EventList.jsx'
import Logo from './Logo.jsx'

const useHash = () => {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const on = () => setHash(window.location.hash)
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const [path, query = ''] = (hash.replace(/^#/, '') || '/').split('?')
  return { path, params: new URLSearchParams(query) }
}

const Login = ({ sso, error, onPassword }) => {
  const [value, setValue] = useState('')
  const authError = new URLSearchParams(window.location.search).get('auth_error')
  return (
    <div className="login-page">
      <main className="login-main">
        <a href="https://www.coworking-metz.fr" aria-label="Coworking Metz"><Logo className="logo" background="#f9b000" /></a>
        <div className="login-body">
          <h1>Évènements du Poulailler</h1>
          <p>Créez et organisez les évènements du coworking, affichés dans l’application des membres.</p>
          {authError && <p className="error">{authError === 'forbidden' ? 'Ce compte WordPress n’est pas administrateur.' : 'La connexion a échoué, réessayez.'}</p>}
          {sso ? (
            <a className="btn primary" href="/api/auth/login">Se connecter avec WordPress</a>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); onPassword(value) }}>
              <label>Mot de passe<input type="password" value={value} onChange={(e) => setValue(e.target.value)} autoFocus /></label>
              {error && <p className="error">{error}</p>}
              <button className="btn primary" type="submit">Entrer</button>
            </form>
          )}
        </div>
      </main>
      <aside className="login-art" aria-hidden="true"><img src="/typo-lepoulailler.png" alt="" /></aside>
    </div>
  )
}

export default function App() {
  const { path, params } = useHash()
  const [info, setInfo] = useState(null)
  const [auth, setAuth] = useState({ loading: true, user: null, sso: false, error: '' })

  const check = useCallback(async () => {
    const { sso } = await fetch('/api/auth/config').then((r) => r.json()).catch(() => ({ sso: false }))
    try {
      const me = sso ? (await api('/auth/me')).user : { name: 'Admin' }
      if (!sso) await api('/info') // vérifie le mot de passe mémorisé
      setAuth({ loading: false, user: me, sso, error: '' })
    } catch {
      setAuth({ loading: false, user: null, sso, error: '' })
    }
  }, [])

  useEffect(() => { setUnauthorizedHandler(() => setAuth((a) => ({ ...a, user: null }))); check() }, [check])

  useEffect(() => { if (auth.user) api('/info').then(setInfo).catch(() => {}) }, [auth.user])

  if (auth.loading) return <p className="center">Chargement…</p>
  if (!auth.user) {
    return <Login sso={auth.sso} error={auth.error} onPassword={async (pw) => {
      setPassword(pw)
      await check()
      if (!sessionStorage.getItem('events-admin-password')) return
      setAuth((a) => (a.user ? a : { ...a, error: 'Mot de passe incorrect' }))
    }} />
  }

  const logout = async () => { await fetch('/api/auth/logout', { method: 'POST' }); setPassword(''); setAuth({ ...auth, user: null }) }
  const edit = path.match(/^\/event\/([^/]+)$/)
  return (
    <>
      <header className="topbar">
        <a href="#/" className="brand"><Logo className="logo" background="#ffffff" /><span>Évènements</span></a>
        <span className="grow" />
        <span className="muted">{auth.user.name}</span>
        <button className="btn" onClick={logout}>Déconnexion</button>
      </header>
      <main className="page">
        {path === '/new' ? <EventEditor key={`new-${params.get('date')}`} uid={null} date={params.get('date')} info={info} />
          : edit ? <EventEditor key={`${edit[1]}-${params.get('occurrence')}`} uid={edit[1]} occurrence={params.get('occurrence')} info={info} />
          : path === '/calendar' ? <CalendarView month={params.get('month')} info={info} />
          : <EventList info={info} />}
      </main>
    </>
  )
}
