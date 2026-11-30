// Format de la DESCRIPTION des évènements, tel que le lit l'API tickets-backend (lib/services/calendar.js) :
//  - les URLs « seules » (pas dans un lien Markdown, pas précédées de « : ») sont retirées du texte ;
//    celles qui finissent par .jpg/.jpeg/.png/.gif sont les visuels, la première autre URL est le bouton « Consulter »,
//    les suivantes sont ignorées par l'appli ;
//  - le reste est du Markdown ;
//  - un commentaire HTML `<!-- { "shufflePicturesOrder": true } -->` porte la configuration (JSON).
// parseDescription / composeDescription doivent rester inverses l'un de l'autre : éditer un évènement ne doit rien perdre.

// Même expression que le serveur de l'appli : toute divergence changerait ce que voient les membres.
const LONELY_URL = /(?<!]\()(?<!:\s)(?<!\[[^\]]*]\()(?<!\[[^\]]*]:\s*)\bhttps?:\/\/[^\s<>\])]+/g
const CONFIG = /<!--\s*({[\s\S]*?})\s*-->/g

export const isImageUrl = (url) => /\.(jpeg|jpg|gif|png)$/.test(url)

/**
 * Une URL d'image dont l'extension n'est pas visible (lien de partage, CDN…) n'est pas reconnue comme image :
 * on ajoute `ext=.png` en fin d'URL, comme le faisaient les rédacteurs à la main.
 */
export const asImageUrl = (url) => {
  const clean = String(url).trim()
  if (isImageUrl(clean)) return clean
  return `${clean}${clean.includes('?') ? '&' : '?'}ext=.png`
}

export const parseDescription = (raw = '') => {
  let config = {}
  const text = String(raw)
    .replaceAll('&amp;', '&')
    .replace(CONFIG, (_, json) => {
      try { config = { ...config, ...JSON.parse(json.replaceAll(/[“”]/g, '"').replaceAll(/[‘’]/g, "'")) } } catch { /* config illisible : ignorée */ }
      return ''
    })
  const urls = [...new Set((text.match(LONELY_URL) ?? []).map((u) => u.replaceAll(/[[\]]/g, '')))]
  const body = text.replace(LONELY_URL, '').replaceAll(/\n{3,}/g, '\n\n').trim()
  const images = urls.filter(isImageUrl)
  const others = urls.filter((u) => !isImageUrl(u))
  return { images, link: others[0] ?? null, extraLinks: others.slice(1), body, config }
}

export const composeDescription = ({ images = [], link = null, extraLinks = [], body = '', config = {} }) => {
  const cfg = Object.fromEntries(Object.entries(config).filter(([, v]) => v !== false && v != null))
  return [
    ...images.map(asImageUrl),
    body.trim(),
    ...[link, ...extraLinks].filter(Boolean),
    Object.keys(cfg).length ? `<!-- ${JSON.stringify(cfg)} -->` : '',
  ].filter(Boolean).join('\n\n')
}
