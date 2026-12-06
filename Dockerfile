# syntax=docker/dockerfile:1

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Kullanılmayan Squirrel.Windows eş bağımlılığının yerel stub paketi (package.json overrides).
COPY tools/npm-stubs ./tools/npm-stubs
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Standalone çıktısı (.next/standalone/server.js) yalnızca imaj derlenirken
# üretilir; next.config.ts bu değişkene bakar. Yerel `npm start` ve eval
# koşucusu `next start` kullandığı için standalone orada AÇILMAZ.
ENV BUILD_STANDALONE=1
# Sürüm parmak izi: imajda .git yok, SHA build-arg ile verilir; /api/health döndürür.
ARG GIT_SHA=""
ARG BUILD_TIME=""
ENV BUILD_SHA=${GIT_SHA}
ENV BUILD_TIME=${BUILD_TIME}
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs

COPY --from=build /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static

RUN mkdir -p /app/.data && chown nextjs:nodejs /app/.data

USER nextjs
EXPOSE 3000

CMD ["node", "server.js"]
