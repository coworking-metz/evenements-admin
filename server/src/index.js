// Point d'entrée (node server/src/index.js, ou pm2). La construction de l'app est dans app.js pour pouvoir être testée.
import { HOST, PORT, buildApp } from './app.js'

const app = await buildApp()
await app.listen({ port: PORT, host: HOST })
