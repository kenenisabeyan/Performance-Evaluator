# syntax=docker/dockerfile:1.7
# ASTU-EPMS Hardened Multi-Stage Production OCI Container
# Runtime target: ASTU Node.js 22 LTS + Enforced Preflight (scripts/start-enforced.mjs)
# Security: Non-root UID/GID 1001, production dependencies only, zero embedded secrets.

FROM node:22.18.0-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# 1. Production-only dependency layer (no devDependencies, scripts disabled; zero legacy-peer-deps needed)
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts \
  && npm cache clean --force

# 2. Clean build stage (installs full deps cleanly solely to compile Next.js)
FROM base AS builder
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY next.config.mjs postcss.config.mjs jsconfig.json components.json middleware.js instrumentation.js ./
COPY app ./app
COPY components ./components
COPY lib ./lib
COPY models ./models
COPY scripts ./scripts
COPY assets ./assets
COPY public ./public
RUN npm run build \
  && rm -rf .next/cache public/uploads/profiles/* \
  && mkdir -p public/uploads/profiles \
  && touch public/uploads/profiles/.gitkeep

# 3. Minimal non-root runtime stage
FROM node:22.18.0-alpine AS runner
WORKDIR /app

ARG GIT_COMMIT=unknown
ARG RELEASE_VERSION=0.1.0
LABEL org.opencontainers.image.title="ASTU-EPMS" \
      org.opencontainers.image.description="ASTU Employee Management & Performance Evaluation System" \
      org.opencontainers.image.version="${RELEASE_VERSION}" \
      org.opencontainers.image.revision="${GIT_COMMIT}" \
      org.opencontainers.image.vendor="Adama Science and Technology University"

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* \
  && addgroup -g 1001 -S nodejs \
  && adduser -S nextjs -u 1001 -G nodejs

# Copy pure production dependencies and compiled application artifacts
COPY --from=prod-deps --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/package-lock.json ./package-lock.json
COPY --from=builder --chown=nextjs:nodejs /app/next.config.mjs ./next.config.mjs
COPY --from=builder --chown=nextjs:nodejs /app/middleware.js ./middleware.js
COPY --from=builder --chown=nextjs:nodejs /app/instrumentation.js ./instrumentation.js
COPY --from=builder --chown=nextjs:nodejs /app/.next ./.next
COPY --from=builder --chown=nextjs:nodejs /app/app ./app
COPY --from=builder --chown=nextjs:nodejs /app/components ./components
COPY --from=builder --chown=nextjs:nodejs /app/lib ./lib
COPY --from=builder --chown=nextjs:nodejs /app/models ./models
COPY --from=builder --chown=nextjs:nodejs /app/scripts ./scripts
COPY --from=builder --chown=nextjs:nodejs /app/assets ./assets
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Restrict code writes while keeping .next/cache and optional volume mount paths safe
RUN chmod -R a-w /app/app /app/components /app/lib /app/models /app/scripts /app/assets /app/next.config.mjs /app/middleware.js /app/instrumentation.js /app/package.json /app/package-lock.json \
  && mkdir -p /app/.next/cache /app/storage/uploads/evidence /app/public/uploads/profiles \
  && chown -R nextjs:nodejs /app/.next/cache /app/storage /app/public/uploads/profiles

USER 1001:1001
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health?probe=live').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Preserves signal forwarding (SIGINT/SIGTERM) through start-enforced.mjs -> next start
ENTRYPOINT ["node", "scripts/start-enforced.mjs"]
CMD ["--target=production"]
