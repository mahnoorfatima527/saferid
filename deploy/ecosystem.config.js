/* PM2 (without Docker):  npm i -g pm2 && pm2 start deploy/ecosystem.config.js && pm2 save && pm2 startup
   All on the VPS: saferide-api (serves pages + API, runs the monitor) + saferide-gps.
   API on Vercel:  pm2 start deploy/ecosystem.config.js --only saferide-gps,saferide-worker */
module.exports = {
  apps: [
    { name: 'saferide-api', cwd: __dirname + '/../server', script: 'server.js', instances: 1, autorestart: true, max_memory_restart: '300M',
      env: { NODE_ENV: 'production' }, time: true },
    { name: 'saferide-gps', cwd: __dirname + '/../server', script: 'tcp/gps-tcp-server.js', instances: 1, autorestart: true, max_memory_restart: '200M',
      kill_timeout: 5000, env: { NODE_ENV: 'production' }, time: true },
    { name: 'saferide-worker', cwd: __dirname + '/../server', script: 'worker.js', instances: 1, autorestart: true, max_memory_restart: '200M',
      env: { NODE_ENV: 'production' }, time: true }
  ]
};
