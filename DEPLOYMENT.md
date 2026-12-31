# Deployment

> **Status:** tested end to end on one machine with Docker (see "What was tested"). It has not been deployed to a public server: that needs a host and a domain chosen by the owner.

## Components

| Component      | Requirement                                           | Options                                                             |
| -------------- | ----------------------------------------------------- | ------------------------------------------------------------------- |
| Web app        | Node 22 runtime for Next.js 16                        | Vercel, a container on any VM, Fly.io, Render, a Kubernetes cluster |
| Database       | PostgreSQL 16+ with pgvector                          | Managed Postgres (Neon, Supabase, RDS, Cloud SQL) or self-hosted    |
| Queue          | Redis 7+                                              | Managed Redis or self-hosted                                        |
| Workers        | **Long-running** Node processes with FFmpeg and fonts | VM or container. **Not** serverless functions.                      |
| Object storage | S3-compatible                                         | S3, R2, MinIO, GCS (S3 API)                                         |

Video rendering and narration run only on dedicated workers. Serverless request timeouts are too short, and those functions lack FFmpeg.

From Milestone 8, run at least one worker next to the web app: `pnpm worker`, with the same environment and `REDIS_URL`. It processes research, drafting, media, image and narration jobs, and re-queues interrupted jobs when it starts. Free local narration needs `espeak-ng` (or Piper and a voice model) installed on the worker. Rendering needs `ffmpeg` (with ffprobe, libx264 and libass) and a TrueType font (`fonts-dejavu-core`, or set `VIDEO_FONT_PATH`) on the worker. The web server needs them too, for thumbnails and music checks, which take well under a second; a host without FFmpeg shows a clear error for those two actions. Renders need temporary disk space of roughly twice the finished film. Several workers can share one queue. `QUEUE_PREFIX` keeps environments that share a Redis server apart.

## One server with Docker

Everything on one machine: web server, worker, scheduler, PostgreSQL, Redis, nightly backups, and Caddy, which gets the https certificate by itself. 2 CPUs, 4 GB of memory and 40 GB of disk are a reasonable start; video rendering is what needs more.

1. Point the domain's DNS record at the server and open ports 80 and 443.
2. Create `.env.production` next to the compose file. It is ignored by git. Only these are required; add any others from `.env.example`:

   ```bash
   SITE_DOMAIN=example.org
   NEXT_PUBLIC_SITE_URL=https://example.org
   # Shown on the privacy page
   NEXT_PUBLIC_CONTACT_EMAIL=
   # openssl rand -hex 24 (letters and digits only)
   POSTGRES_PASSWORD=
   # openssl rand -base64 32
   AUTH_SECRET=
   # openssl rand -hex 32
   CRON_SECRET=
   ```

3. Start it. Migrations and reference data are applied before the web server starts:

   ```bash
   docker compose --env-file .env.production -f docker-compose.production.yml up -d --build
   ```

4. Create the first Super Administrator:

   ```bash
   docker compose --env-file .env.production -f docker-compose.production.yml run --rm -e ADMIN_EMAIL=you@example.org -e ADMIN_PASSWORD='a long passphrase' web node_modules/.bin/tsx --conditions=react-server scripts/create-admin.ts
   ```

To update, fetch the new code and run step 3 again. Keep `AUTH_SECRET` safe outside the server too: it signs sessions and encrypts the YouTube connection, and a backup does not contain it.

`NEXT_PUBLIC_*`, `MAP_STYLE_URL` and `MAP_SOURCES` are fixed when the image is built. Change them in `.env.production` and rebuild.

## Build and run

```bash
pnpm install --frozen-lockfile   # also generates the Prisma client
pnpm db:deploy                   # apply migrations
pnpm db:seed                     # licences and categories (idempotent)
pnpm build
pnpm start            # serves on $PORT (default 3000)
```

Health: `GET /api/health` answers 503 when the database does not respond. It also reports the queue, which readers do not need, so a Redis failure does not take the site out of service. Point an uptime monitor at it.

## Configuration

Set environment variables from `.env.example` in the host's secret manager. `AUTH_URL` must be the public https origin (cookies are then marked Secure). **Always put a proxy in front of the app** that replaces the `X-Forwarded-For` header with the visitor's address, as the bundled Caddy file does. If several proxies add to that header (for example a CDN and then a load balancer), list them in `TRUSTED_PROXIES`; otherwise all visitors share one rate limit. Never bake secrets into images. Only `NEXT_PUBLIC_*` values reach the browser.

## Scheduled publishing

Articles scheduled in the Studio's publishing calendar are published by `POST /api/cron/publish`. Set `CRON_SECRET` (at least 32 characters) and call the endpoint every few minutes from any scheduler:

```bash
curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-site.example/api/cron/publish
```

The same call reads back from YouTube the videos that are still processing or whose scheduled time has come. YouTube releases a scheduled video by itself; this call is what makes the site show it. Set the `YOUTUBE_OAUTH_*` values and the same `AUTH_SECRET` on the web server and the worker.

Without `CRON_SECRET` the endpoint answers 404 and editors publish due articles from the calendar instead.

## Uploads

Server Actions accept request bodies up to 11 MB (`next.config.ts`) so the media library can take 10 MB images. A reverse proxy in front of the app must allow at least that body size.

## Backups

`scripts/backup.sh` copies the database and local files, checks that the copy is readable, writes checksums, and deletes copies older than `BACKUP_KEEP_DAYS` (14). The compose file runs it nightly into `./backups` (`BACKUP_PATH`). **Copy that folder to another machine or provider**: a backup on the same disk does not survive the loss of the server. With `STORAGE_DRIVER=s3` the files are not copied; switch on versioning at the storage provider.

`scripts/restore.sh` restores only into an empty database and an empty folder, so it cannot overwrite a live site:

```bash
createdb historyverse_restored
DATABASE_URL=postgresql://…/historyverse_restored STORAGE_LOCAL_DIR=/new/folder scripts/restore.sh backups/historyverse-<time>.dump
```

Look at the restored copy, then point `DATABASE_URL` at it. Repeat this drill every few months.

## Security

- **Headers** are in `src/config/security-headers.ts`: a content security policy, HSTS on https sites, no framing, no camera, microphone or location. An end-to-end test fails if any page breaks the policy.
- **Inline scripts** are still allowed by the policy. Next.js puts page data into inline scripts, and a per-request nonce would make every page fully dynamic (Next.js documents the two as incompatible). Scripts from other sites, `eval` in production, plugins and foreign form targets are blocked, and no page inserts unescaped HTML.
- **A richer map** (`MAP_STYLE_URL`) must list its tile, font and icon hosts in `MAP_SOURCES`, or the browser blocks them.
- **Access:** a unit test fails if a Studio action does not check a permission first.
- **Rate limits:** sign-in limits live in the database. Limits on search, Ask History and counting are per server process.
- **Dependencies:** `pnpm audit --prod` before each release.

## Monitoring

- Every unhandled server error is one JSON line on stderr with a `digest`, which is the error number readers see. Routes are counted and shown at `/admin/analytics`.
- Logs contain no query strings, questions, cookies or credentials.
- No alert is sent by itself. Use an uptime monitor on `/api/health` and, if wanted, a log service.

## Caching

Static files under `/_next/static` are cached for a year and public media for a day, so a CDN in front works without settings. Do not let it cache HTML: pages contain content read at request time.

## What was tested

- The production image was built and the compose stack started from empty volumes: migrations, reference data, web server, worker, scheduler, nightly backup, restore into an empty database.
- Fake `X-Forwarded-For` headers did not get around the sign-in limit; the site recovered by itself after the database and Redis were stopped and started.
- Video rendering and narration tests passed with the FFmpeg and eSpeak NG versions inside the image.
- On a 4-core machine that also ran the load generator: about 45 to 50 full pages per second, no errors with 50 simultaneous connections. On a simulated slow phone (4 times slower processor, 1.6 Mbit/s) the main content appeared within 1.6 seconds and layout shift stayed below 0.06.
- **Not tested:** a public domain with a real certificate, a CDN, S3 with a real provider, and a server with real traffic.
