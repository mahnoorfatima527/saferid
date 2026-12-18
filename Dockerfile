# One image for both backend processes (API and GPS TCP service). Build from the project root.
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev && npm cache clean --force
COPY index.html signup.html about.html student.html driver.html admin.html ./
COPY css ./css
COPY js ./js
COPY assets ./assets
COPY server ./server
RUN rm -f server/.env server/vapid.json && mkdir -p /data && chown node:node /data
USER node
WORKDIR /app/server
EXPOSE 3000 5023
# default: API server. GPS TCP service: command: ["node", "tcp/gps-tcp-server.js"]   worker (alerts): ["node", "worker.js"]
CMD ["node", "server.js"]
