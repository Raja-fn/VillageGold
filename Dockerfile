# Village Gold: storefront + API in one container
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY Backend/package*.json Backend/
RUN cd Backend && npm ci --omit=dev && npm cache clean --force

COPY Backend/ Backend/
COPY Frontend/ Frontend/

# Database lives here: mount a persistent volume at /app/Backend/data
RUN mkdir -p Backend/data && chown -R node:node Backend/data
VOLUME ["/app/Backend/data"]

USER node
WORKDIR /app/Backend
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
