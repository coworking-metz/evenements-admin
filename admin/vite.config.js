import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// Le proxy lit EVENTS_PORT dans le .env de la racine, comme le serveur.
// Port 32120 : celui des redirect_uri déjà enregistrés pour le client SSO de développement.
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, '..', ''), ...process.env }
  const target = `http://127.0.0.1:${env.EVENTS_PORT || 3100}`
  return {
    plugins: [react()],
    server: { port: 32120, strictPort: true, proxy: { '/api': target, '/media': target } },
  }
})
