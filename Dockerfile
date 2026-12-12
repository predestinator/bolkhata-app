# BolKhata: static app + tiny zero-dependency Node server (optional Wispr Flow proxy). No build step.
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js index.html pay.html styles.css manifest.webmanifest sw.js icon.svg ./
COPY src ./src
COPY icons ./icons
COPY docs/screenshots ./docs/screenshots
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:8080/healthz || exit 1
CMD ["node", "server.js"]
