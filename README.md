# Évènements du Poulailler

Petite app d'administration (avec SSO WordPress) pour gérer le calendrier d'évènements du coworking **Le Poulailler** (Metz) :
créer, modifier, dupliquer et supprimer les évènements du calendrier Nextcloud, avec un éditeur visuel pour la description
et l'envoi de visuels. Les évènements sont ceux affichés dans l'application mobile du coworking.

- **`server/`** : API Fastify. Parle CalDAV à Nextcloud, publie les visuels (WebDAV + lien public), SSO WordPress.
- **`admin/`** : interface React (liste, vue calendrier mensuelle, éditeur visuel Markdown, visuels, récurrences, aperçu), aux couleurs du Poulailler (poule, jaune Poulailler, indigo, Inter, thème sombre automatique), comme le Manager.
- Pas de base de données : le calendrier Nextcloud est la source de vérité.

## Démarrage

```bash
npm install
cp .env.example .env     # puis renseigner (voir ci-dessous)
npm run dev              # serveur (http://localhost:3100) + interface (http://localhost:32120)
npm test
```

Prérequis : Node 22 ou plus.

### Sans Nextcloud (développement)

Sans les variables `NEXTCLOUD_*` (ou avec `EVENTS_LOCAL=1`), l'app travaille sur un calendrier local :
un fichier `.ics` par évènement dans `server/data/calendar/`, et les visuels dans `server/data/media/`.
Pour le remplir depuis un export du calendrier :

```bash
npm run seed -- chemin/vers/export.ics
```

### Avec Nextcloud

Renseigner `NEXTCLOUD_URL`, `NEXTCLOUD_USER`, `NEXTCLOUD_APP_PASSWORD` (mot de passe d'application : *Paramètres personnels → Sécurité*),
`CALENDAR_PATH` (chemin CalDAV du calendrier, par exemple `/remote.php/dav/calendars/<utilisateur>/<calendrier>/`) et `MEDIA_DIR`
(dossier du Drive où déposer les visuels, créé au premier envoi).

> En renseignant ces variables en développement, l'app écrit dans le **vrai** calendrier. Utiliser `EVENTS_LOCAL=1` pour l'éviter.

### SSO WordPress

Connexion avec le compte WordPress du coworking, réservée aux administrateurs (OAuth2, Authorization Code + PKCE, client public sans secret).
Dans « WP OAuth Server », créer un client **sans secret** (grant `authorization_code`) avec comme URL de redirection
`<PUBLIC_URL>/api/auth/callback`, puis renseigner `WP_URL`, `WP_CLIENT_ID`, `PUBLIC_URL`, `SESSION_SECRET` (`openssl rand -hex 32`).
Sans SSO configuré, un mot de passe unique (`ADMIN_PASSWORD`) sert à se connecter.

## Format des évènements

L'API de l'appli (`tickets-backend`, `lib/services/calendar.js`) lit la description de chaque évènement ainsi, et cette app l'écrit de la même façon :

| Dans la description | Rôle dans l'appli |
| --- | --- |
| URL seule se terminant par `.jpg`, `.jpeg`, `.png` ou `.gif` | Visuel (carrousel). Une URL sans extension visible reçoit `&ext=.png`. |
| Première autre URL seule | Bouton « Consulter ». Les suivantes sont ignorées (et conservées à l'édition). |
| Reste du texte | Description en Markdown (gras, italique, listes, liens). |
| `<!-- { "shufflePicturesOrder": true } -->` | Configuration : ordre aléatoire des visuels. |

Récurrences, exceptions (`RECURRENCE-ID`) et séries liées (`RELATED-TO;RELTYPE=SIBLING`) suivent les conventions de Nextcloud :
« cette occurrence et les suivantes » coupe la série (`UNTIL` = début − 1 s) et crée un nouvel évènement lié.

## Déploiement

En production : https://calendrier.coworking-metz.fr.

`pm2` (`ecosystem.config.cjs`, un seul process) derrière un reverse proxy HTTPS ; l'app écoute sur `127.0.0.1:<EVENTS_PORT>`.
Mise à jour : `./scripts/deploy.sh` sur le serveur. L'URL publique (`PUBLIC_URL`, en https) doit être enregistrée comme URL de redirection du client SSO.

## Licence

[MIT](LICENSE.md)
