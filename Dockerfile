# One image for the web server, the background worker, migrations and the scheduler.
# NEXT_PUBLIC_* values and the map addresses are fixed when the image is built, so build it for
# the address it will be served from. No secret is needed, or used, during the build.
FROM node:22-trixie-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1 PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

FROM base AS build
# Prisma looks for OpenSSL to choose its engine.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile
COPY . .
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_CONTACT_EMAIL=
ARG MAP_STYLE_URL=
ARG MAP_SOURCES=
RUN test -n "$NEXT_PUBLIC_SITE_URL" || (echo "Set the build argument NEXT_PUBLIC_SITE_URL, e.g. https://example.org" && exit 1)
RUN pnpm build && rm -rf .next/cache && CI=true pnpm prune --prod --ignore-scripts

FROM base AS run
ENV NODE_ENV=production PORT=3000 STORAGE_LOCAL_DIR=/data/storage
# FFmpeg renders and checks media, eSpeak NG speaks narration, DejaVu is the captions' font.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates ffmpeg espeak-ng fonts-dejavu-core tini \
  && rm -rf /var/lib/apt/lists/* \
  && corepack prepare pnpm@10.28.0 --activate \
  && mkdir -p /data/storage && chown node:node /data/storage
COPY --from=build --chown=node:node /app ./
USER node
VOLUME /data/storage
EXPOSE 3000
ENTRYPOINT ["tini", "--"]
CMD ["node_modules/.bin/next", "start"]
