# syntax=docker/dockerfile:1
# NOTE: not built/verified in the authoring environment (Docker was not installed). Build it in CI before relying on it.
FROM node:24-alpine AS deps
WORKDIR /app
RUN apk add --no-cache python3 make g++   # native build fallback for bcrypt if no prebuilt binary matches
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN apk add --no-cache tini
COPY --from=deps /app/node_modules ./node_modules
COPY package.json server.js ./
COPY src ./src
COPY docs/openapi.json ./docs/openapi.json
USER node
EXPOSE 5000
# Liveness only (no dependency checks, so a Redis/Mongo blip does not restart the container)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# tini forwards SIGTERM so server.js can shut down gracefully
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server.js"]
