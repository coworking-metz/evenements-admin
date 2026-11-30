// Client de l'API. Avec le SSO, l'authentification est un cookie de session ; sans SSO (dev), un mot de passe en Bearer.
const KEY = 'events-admin-password'
export const getPassword = () => sessionStorage.getItem(KEY) ?? ''
export const setPassword = (value) => (value ? sessionStorage.setItem(KEY, value) : sessionStorage.removeItem(KEY))

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status }
}

let onUnauthorized = () => {}
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn }

export const api = async (path, { method = 'GET', body, query } = {}) => {
  const qs = query ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== ''))}` : ''
  const headers = {}
  if (getPassword()) headers.Authorization = `Bearer ${getPassword()}`
  const isForm = body instanceof FormData
  if (body && !isForm) headers['Content-Type'] = 'application/json'
  const res = await fetch(`/api${path}${qs}`, { method, headers, body: body ? (isForm ? body : JSON.stringify(body)) : undefined, credentials: 'same-origin' })
  if (res.status === 401) { onUnauthorized(); throw new ApiError('Session expirée', 401) }
  if (res.status === 204) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(data.error || `Erreur ${res.status}`, res.status)
  return data
}

export const uploadImage = (file) => {
  const form = new FormData()
  form.append('file', file)
  return api('/media', { method: 'POST', body: form })
}
