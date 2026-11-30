// pm2 : EVENTS_NODE=/chemin/vers/node22 pm2 start ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: 'evenements-admin',
      script: 'server/src/index.js',
      cwd: __dirname,
      interpreter: process.env.EVENTS_NODE || 'node', // Node >= 22
      node_args: '--env-file-if-exists=.env',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_memory_restart: '400M',
    },
  ],
}
