---
title: "Migrating Self-Hosted Analytics to Node.js 26"
description: "Upgrade a Podman Node.js analytics service on Fedora CoreOS to Node 26 and built-in node:sqlite, leaving Express as the only dependency."
pubDate: 2026-12-25
tags:
  - Fedora CoreOS
  - Node.js
  - GNU/Linux
  - VPS
  - Database
  - Security
  - Podman
  - SQLite
---

Almost a year after deploying my [self-hosted analytics service](/blog/2025-10-31-self-hosted-lightweight-analytics-via-a-remote-endpoint/) in early 2026 on a small Fedora CoreOS VPS, it's time for an upgrade.

I migrated the service to **Node.js `v26.15.1`**, switched from `better-sqlite3` to the built-in **`node:sqlite`** module, removed `cors`, and patched four npm advisories—leaving **`express` as the only direct dependency** with zero native addons. And the exciting thing is, I no longer have to deal with `toolbox`. This post documents the migration process and implementation.

## Why Upgrade (and Why Stay on Node.js)

My running container was missing nearly a year of Node.js 22 security releases (through `v22.24.0`), and Node.js 22 is approaching End-of-Life:

| Line | Status (December 2026) | End-of-Life |
| :--- | :--- | :--- |
| Node.js 22 (`node:22-alpine`) | Maintenance LTS | April 30, 2027 |
| Node.js 24 (`node:24-alpine`) | Maintenance LTS | April 30, 2028 |
| Node.js 26 (`node:26-alpine`) | Active LTS | April 30, 2029 |

I chose **Node.js 26** for the longest support window. Node.js `v26.15.1` patched `CVE-2026-143945`, a critical `JSON.parse()` use-after-free vulnerability affecting Node.js 26.x releases before `26.15.1` (it did not affect Node.js 22 or 24). Because `/track` parses untrusted JSON payloads from public requests, checking the exact patch version matters.

I also considered rewriting the service on Bun or Deno, but the live container uses only **~28 MB of RAM** behind Caddy. Node.js 26 already includes `node:sqlite`, so I dropped `better-sqlite3` without switching runtimes or rewriting the Express server.

---

## Migration to Node.js 26 and node:sqlite

### Step 1: Back up files, tag the current image, and inspect `server.js`

Tag the image ID used by the running container for a quick rollback, and inspect `server.js` for any `better-sqlite3`-specific calls or `cors` usage:

```bash
cd ~/page-stats
mkdir -p "$HOME/page-stats-backup"
cp Dockerfile package.json package-lock.json server.js "$HOME/page-stats-backup/"
podman tag "$(podman inspect --format '{{.Image}}' page-stats)" localhost/page-stats:node22-backup

grep -n -E 'better-sqlite3|new Database|\.transaction|hasOwnProperty|\.pragma\(|cors' server.js
sudo grep -n -A 6 'Access-Control' /etc/caddy/Caddyfile
```

If `server.js` only uses `db.exec()`, `db.prepare()`, `.run()`, `.get()`, and `.all()`—and Caddy already sends the `Access-Control-Allow-*` headers—the service can move straight to built-in `node:sqlite` and remove `cors` as well.

### Step 2: Update `server.js` to use `node:sqlite` (and drop unused `cors`)

Open `~/page-stats/server.js` (`nano ~/page-stats/server.js`) and update the SQLite import and constructor:

```js
// Before:
const Database = require("better-sqlite3");
// After:
const { DatabaseSync } = require("node:sqlite");

// Before:
const db = new Database("./data/stats.db");
// After:
const db = new DatabaseSync("./data/stats.db", { timeout: 5000 });
```

Two small behavioural differences are worth knowing when moving from `better-sqlite3` to `node:sqlite`:

- **`timeout` defaults to `0 ms`:** `better-sqlite3` defaults to a `5000 ms` busy timeout, whereas `node:sqlite` fails immediately on lock contention unless configured. Passing `{ timeout: 5000 }` protects the connection from the first statement alongside `PRAGMA busy_timeout = 5000;`.
- **Null-prototype rows:** `node:sqlite` returns `Object.create(null)` row objects. Spread (`{ ...row }`), `JSON.stringify` / `res.json()`, and property reads (`row.path`) all work identically—only `row.hasOwnProperty(...)` would throw.

If `server.js` also contains an unused `const cors = require("cors");` (as mine did, since Caddy already sets all four `Access-Control-*` headers), delete that line too:

```bash
sed -i '/^const cors = require("cors");$/d' ~/page-stats/server.js
```

### Step 3: Remove `better-sqlite3` and `cors`, then fix npm vulnerabilities

Copy only `package.json` and `package-lock.json` into a separate temporary directory (`$HOME/page-stats-mig`) before running `npm` inside a helper container. Mounting all of `~/page-stats` with `:Z` would relabel `~/page-stats/data` with a different SELinux MCS category and break live SQLite writes:

```bash
mkdir -p "$HOME/page-stats-mig"
cp "$HOME/page-stats/package.json" "$HOME/page-stats/package-lock.json" "$HOME/page-stats-mig/"

podman pull docker.io/library/node:26-alpine

podman run --rm -v "$HOME/page-stats-mig:/app:Z" -w /app \
  docker.io/library/node:26-alpine \
  npm uninstall --package-lock-only better-sqlite3 cors

cat "$HOME/page-stats-mig/package.json"
```

Confirm that `dependencies` now lists only `"express": "^5.2.1"` (or the installed Express version).

Next, audit the old lockfile. Mine initially reported four transitive vulnerabilities (`1 moderate`, `2 high`, `1 critical`), including one directly touching request-body parsing middleware used by this app:

- **`body-parser` (high):** DoS via invalid limit values ([GHSA-v422-hmwv-36x6](https://github.com/advisories/GHSA-v422-hmwv-36x6)) and trailing bytes after compressed request bodies ([GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828)).
- **`path-to-regexp` (high):** ReDoS issues ([GHSA-j3q9-mxjg-w52f](https://github.com/advisories/GHSA-j3q9-mxjg-w52f), [GHSA-27v5-c462-wpq7](https://github.com/advisories/GHSA-27v5-c462-wpq7)).
- **`proxy-addr` (critical):** IP spoofing via IPv4-mapped IPv6 trust subnets with short IPv4-sized prefixes ([GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h)). Numeric `trust proxy` (`1`) does not use that subnet configuration, though upgrading removes the vulnerable package version anyway.
- **`qs` (moderate):** Several parsing and serialisation DoS advisories ([GHSA-w7fw-mjwx-w883](https://github.com/advisories/GHSA-w7fw-mjwx-w883), [GHSA-q8mj-m7cp-5q26](https://github.com/advisories/GHSA-q8mj-m7cp-5q26), [GHSA-4mjr-xmp4-gh2g](https://github.com/advisories/GHSA-4mjr-xmp4-gh2g), [GHSA-6pq8-jhm2-2vcw](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw)).

All four had non-breaking fixes available. Inspect and patch them in the same helper directory, then copy the updated files back:

```bash
podman run --rm -v "$HOME/page-stats-mig:/app:Z" -w /app \
  docker.io/library/node:26-alpine \
  npm audit

podman run --rm -v "$HOME/page-stats-mig:/app:Z" -w /app \
  docker.io/library/node:26-alpine \
  npm audit fix --package-lock-only

podman run --rm -v "$HOME/page-stats-mig:/app:Z" -w /app \
  docker.io/library/node:26-alpine \
  npm audit

cp "$HOME/page-stats-mig/package.json" "$HOME/page-stats-mig/package-lock.json" "$HOME/page-stats/"
```

The final audit should report `found 0 vulnerabilities`.

### Step 4: Update the `Dockerfile`, rebuild, and smoke-test

With no native addons left, the `Dockerfile` stays minimal—no Python, `g++`, or `--ignore-scripts`:

```bash
cat > ~/page-stats/Dockerfile <<'EOF'
FROM node:26-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server.js ./
RUN mkdir -p /app/data
EXPOSE 8080
CMD ["node", "server.js"]
EOF
```

Build into a separate candidate tag with `--pull=always`, then smoke-test `express`, `node:sqlite`, and `server.js` syntax:

```bash
cd ~/page-stats
podman build --pull=always -t localhost/page-stats:node26-candidate .

podman run --rm localhost/page-stats:node26-candidate \
  node -e "require('express'); const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(':memory:', { timeout: 5000 }); console.log(process.versions.node, db.prepare('SELECT 1 AS ok').get())"

podman run --rm localhost/page-stats:node26-candidate node --check server.js
```

Confirm the smoke test prints `26.15.1 [Object: null prototype] { ok: 1 }` (or a newer `26.x` patch version) and `node --check server.js` exits silently. Wait until Step 5 to promote `node26-candidate` to `latest`, after stopping the service and backing up `data/`.

### Step 5: Back up the database, promote, restart, and verify

Stopping the service does not guarantee a completed WAL checkpoint—especially if the container ends with `SIGKILL`—but it ensures no writer is active while `cp -a` copies the entire `data/` directory, preserving `stats.db` alongside any `-wal` and `-shm` files so SQLite can recover consistently on open. Using a full timestamp (`%Y%m%d-%H%M%S`) also prevents `cp -a` from nesting a second copy inside an existing backup folder if the migration is repeated on the same day:

```bash
systemctl --user stop page-stats.service && \
cp -a "$HOME/page-stats/data" \
  "$HOME/page-stats-backup/data-$(date +%Y%m%d-%H%M%S)" && \
podman tag localhost/page-stats:node26-candidate \
  localhost/page-stats:latest

systemctl --user start page-stats.service
sleep 2
```

In an interactive shell, chaining `stop`, `cp -a`, and `podman tag` with `&&` ensures `latest` is not promoted if the backup fails, while the separate `start` line resumes the original service. (When wrapped in a `set -e` script, add an explicit fallback or trap so `start` still runs.)

> [!NOTE]
> Because `page-stats.service` uses `Type=simple`, `systemctl --user restart` returns before Podman finishes creating the container. Without the brief `sleep 2`, running `podman exec page-stats node -v` immediately afterwards can fail with `no container with name or ID "page-stats" found`.

Verify the running service, endpoints, and CORS preflight headers from Caddy:

```bash
systemctl --user status page-stats.service --no-pager
podman exec page-stats node -v
curl -s http://localhost:8080/summary | head -n 10
curl -s http://localhost:8080/daily | head -n 10
curl -sI http://localhost:8080/export | head -n 5
curl -sI -X OPTIONS https://api.michifumi.de/v1/ping | grep -iE '^HTTP/|access-control'
```

The output should show `v26.15.1`, the existing analytics data on `/summary` and `/daily`, `HTTP/1.1 200 OK` with `text/csv` on `/export`, and `HTTP/2 204` with all four `access-control-*` headers from Caddy. Finally, load a page on the blog (without a blocker blocking the analytics subdomain) and confirm `total_views` and `last_visit` increment in `/summary`.

### Rollback (if needed)

If anything goes wrong after restarting, switch straight back to the backup image and original files:

```bash
systemctl --user stop page-stats.service
podman tag localhost/page-stats:node22-backup localhost/page-stats:latest
cp "$HOME/page-stats-backup/"{Dockerfile,package.json,package-lock.json,server.js} ~/page-stats/
systemctl --user start page-stats.service
```

### Step 6: Clean up

Once the new container is running smoothly and live writes are confirmed, remove the temporary directory and the old images (keeping `$HOME/page-stats-backup/` as a safety net):

```bash
rm -rf "$HOME/page-stats-mig"
podman rmi localhost/page-stats:node26-candidate \
  localhost/page-stats:node22-backup \
  docker.io/library/node:22-alpine
```
