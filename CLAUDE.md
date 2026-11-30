# Projet : admin des évènements du calendrier Nextcloud (Le Poulailler)

Modèle : l'app `../eink` (Fastify + React/Vite, monorepo npm workspaces, SSO WordPress PKCE, pm2). Même organisation, mêmes conventions.
Les secrets (mot de passe d'application Nextcloud, `SESSION_SECRET`) ne vont que dans `.env` (ignoré par git), jamais dans le dépôt ni dans les logs.

## Objectif
CRUD des évènements du calendrier Nextcloud « Évènements » avec un éditeur visuel et l'envoi de visuels ; ces évènements alimentent l'appli mobile
via `tickets-backend` (`GET /api/calendar/events`, `lib/services/calendar.js`). **Toute modification du format d'écriture doit rester lisible par ce parseur.**

## Code
```
server/src/  index.js (démarrage) · app.js (routes, buildApp) · auth.js (SSO, copié de eink) · service.js (logique au-dessus d'un store)
             events.js (ICS : lecture/écriture, séries) · eventFormat.js (description) · recurrence via events.js
             store-caldav.js / store-files.js (même interface list/put/delete) · media.js (visuels) · tz.js
admin/src/   App (auth + routes par hash : /, /calendar?month=, /new?date=, /event/:uid?occurrence=) · EventList · CalendarView (mois, `GET /api/occurrences`) · EventEditor · RichText (Tiptap→Markdown) · ImagesField · RecurrenceField · dates.js
scripts/     seed-from-ics.mjs (calendrier local depuis un export) · deploy.sh
```
Commandes : `npm run dev` · `npm test` (node:test, 19 tests dont le calendrier réel en fixture) · `npm run build` · `npm run check`.
Ports : API `EVENTS_PORT` (3100), interface de dev **32120** (c'est le port déjà enregistré dans les redirect_uri du client SSO de développement).

## Identité visuelle
Reprise du Manager (`../tickets-manager-web`) : barre jaune Poulailler (`#F9B000` = `miramonYellow` de `colors.ts` du Manager ; `#78350f` en sombre) avec la poule (`Logo.jsx`, générée depuis `LogoMono.vue`), actions en indigo, fond `slate-50` / `stone-900`, police Inter (`typeface-inter`), favicons copiés du Manager, écran de connexion en deux volets (typo « le poulailler » sur fond jaune).
Tout passe par des variables CSS dans `styles.css` (thème sombre via `prefers-color-scheme`) : ne pas coder de couleur en dur.

## Règles de conception
- **Source de vérité = Nextcloud**, pas de base locale. Chaque évènement est une ressource CalDAV (un VCALENDAR : maître + exceptions `RECURRENCE-ID`).
- **On modifie les VEVENT existants** (ical.js) au lieu de les régénérer : on garde `RELATED-TO`, `TRANSP`, `X-…` et tout ce que l'appli Agenda de Nextcloud y a mis.
- Heures en **Europe/Paris** (`DTSTART;TZID=Europe/Paris`), manipulées comme des heures « murales » `YYYY-MM-DDTHH:mm:ss` ; conversion en UTC seulement pour `UNTIL` (`tz.js`).
- `eventFormat.js` : `parseDescription`/`composeDescription` sont inverses l'un de l'autre et utilisent **la même expression** que `tickets-backend` pour repérer les URLs seules.
  Le Markdown de l'éditeur est limité à ce que l'appli affiche : gras, italique, listes, liens (pas de titres, images, code).
- Séries : « cette occurrence » = exception `RECURRENCE-ID` (suppression = `EXDATE`) ; « et les suivantes » = série coupée (`UNTIL` = début − 1 s), nouvelle ressource avec `RELATED-TO;RELTYPE=SIBLING` vers toutes les séries liées (les anciennes sont mises à jour) ; « toute la série » = le maître.
  Les récurrences non gérées par l'éditeur (`custom: true`) sont conservées telles quelles.
- **Verrou optimiste** : le client renvoie l'`etag` lu ; un évènement modifié entre-temps donne 409. Les écritures CalDAV utilisent `If-Match` / `If-None-Match: *`.
- Visuels : redimensionnés par `sharp` (JPEG, 1600 px max) ; sur Nextcloud : envoi WebDAV dans `MEDIA_DIR` + partage public ; l'URL `publicpreview` finit par `&ext=.jpg` pour être reconnue comme image.
- Une ressource illisible est ignorée **avec un message d'erreur dans les logs** (ne jamais la masquer en silence).
- Les tests ne touchent jamais le vrai Nextcloud : faux serveur CalDAV/WebDAV/OCS dans `server/test/harness.js`.

## Pièges connus
`index.js` démarre toujours le serveur (pas de test `process.argv[1]` : sous pm2 il vaut le wrapper de pm2, l'app ne démarrait pas) ; `app.js` exporte `buildApp` pour les tests.
`ical.js` sort déjà des fins de ligne CRLF : ne pas y ajouter de `\r` (le seed le faisait → `\r\r\n` → ressource illisible).

## À faire / à valider
1. Création d'un client OAuth **public** dédié en production (redirect_uri = `<PUBLIC_URL>/api/auth/callback`) ; en développement on réutilise le client des écrans e-ink (port 32120).
2. Vérifier sur l'appli mobile le rendu d'un évènement créé ici (visuels `publicpreview`, Markdown).
3. Déploiement (pm2 + reverse proxy HTTPS), puis sauvegarde du calendrier.
