import { useRef, useState } from 'react'
import { uploadImage } from './api.js'

export default function ImagesField({ images, onChange }) {
  const input = useRef(null)
  const [busy, setBusy] = useState(0)
  const [error, setError] = useState('')
  const [url, setUrl] = useState('')

  const upload = async (files) => {
    setError('')
    const list = [...files].filter((f) => f.type.startsWith('image/'))
    if (!list.length) { setError('Seules les images sont acceptées.'); return }
    setBusy((n) => n + list.length)
    const added = []
    for (const file of list) {
      try { added.push((await uploadImage(file)).url) } catch (e) { setError(`${file.name} : ${e.message}`) } finally { setBusy((n) => n - 1) }
    }
    if (added.length) onChange([...images, ...added])
  }
  const move = (i, d) => { const next = [...images]; [next[i], next[i + d]] = [next[i + d], next[i]]; onChange(next) }

  return (
    <div className="images" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files) }}>
      <ul className="thumbs">
        {images.map((src, i) => (
          <li key={src}>
            <img src={src} alt={`Visuel ${i + 1}`} loading="lazy" />
            <span className="thumb-actions">
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Reculer">←</button>
              <button type="button" disabled={i === images.length - 1} onClick={() => move(i, 1)} aria-label="Avancer">→</button>
              <button type="button" onClick={() => onChange(images.filter((_, j) => j !== i))} aria-label="Retirer">✕</button>
            </span>
          </li>
        ))}
        {Array.from({ length: busy }, (_, i) => <li key={`busy-${i}`} className="busy">Envoi…</li>)}
        <li><button type="button" className="add-tile" onClick={() => input.current.click()}>+ Ajouter<br /><small className="drag-hint">ou glisser ici</small></button></li>
      </ul>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = '' }} />
      <form className="inline" onSubmit={(e) => { e.preventDefault(); if (url.trim()) { onChange([...images, url.trim()]); setUrl('') } }}>
        <input type="url" placeholder="…ou coller l’adresse d’une image" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="btn" type="submit">Ajouter</button>
      </form>
      {error && <p className="error">{error}</p>}
      {images.length > 1 && <p className="muted">L’appli affiche les visuels dans cet ordre (sauf si « ordre aléatoire » est coché).</p>}
    </div>
  )
}
