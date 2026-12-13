# BolKhata: static app + a small Node server (speech/AI proxies; ws for the /api/stream WebSocket). No build step.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# Production dependencies only, exactly as locked (ws); a layer of its own so code changes do not reinstall them.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY server.js devlog.js index.html pay.html styles.css manifest.webmanifest sw.js icon.svg ./
COPY src ./src
COPY icons ./icons
COPY docs/screenshots ./docs/screenshots
ENV PORT=8080
EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:8080/healthz || exit 1
CMD ["node", "server.js"]
