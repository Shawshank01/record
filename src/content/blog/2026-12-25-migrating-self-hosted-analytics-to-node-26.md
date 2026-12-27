---
title: "Migrating Self-Hosted Analytics to Node.js 26"
description: "Upgrade a Podman Node.js analytics service on Fedora CoreOS to Node 26 and built-in node:sqlite, leaving Express as the only dependency."
pubDate: 2026-12-25
updateDate: 2026-12-26
tags:
  - Fedora CoreOS
  - Node.js
  - GNU/Linux
  - VPS
  - Database
  - Security
  - Podman
  - SQLite
  - Caddy
  - Shell Script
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

### Step 1: Back up files, tag the current image, and inspect server.js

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

### Step 2: Update server.js to use node:sqlite (and drop unused cors)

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

### Step 3: Remove better-sqlite3 and cors, then audit the remaining dependencies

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

Before rebuilding, audit the updated dependency tree.

```bash
podman run --rm -v "$HOME/page-stats-mig:/app:Z" -w /app \
  docker.io/library/node:26-alpine \
  npm audit
```

If the audit reports vulnerabilities, review the findings. To apply compatible fixes, update the lockfile and run the audit again to see what remains.

```bash
podman run --rm -v "$HOME/page-stats-mig:/app:Z" -w /app \
  docker.io/library/node:26-alpine \
  npm audit fix --package-lock-only

podman run --rm -v "$HOME/page-stats-mig:/app:Z" -w /app \
  docker.io/library/node:26-alpine \
  npm audit
```

Even if the first audit found no vulnerabilities, copy both files back to the project so the build picks up the dependency changes.

```bash
cp "$HOME/page-stats-mig/package.json" "$HOME/page-stats-mig/package-lock.json" "$HOME/page-stats/"
```

### Step 4: Update the Dockerfile, rebuild, and smoke-test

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
curl -s http://127.0.0.1:8080/summary | head -n 10
curl -s http://127.0.0.1:8080/daily | head -n 10
curl -sI http://127.0.0.1:8080/export | head -n 5
curl -sI -X OPTIONS https://api.michifumi.de/v1/ping | grep -iE '^HTTP/|access-control'
```

The output should show `v26.15.1`, the existing analytics data on `/summary` and `/daily`, `HTTP/1.1 200 OK` with `text/csv` on `/export`, and `HTTP/2 204` with all four `access-control-*` headers from Caddy. Finally, load a page on the blog (without a blocker blocking the analytics subdomain) and confirm `total_views` and `last_visit` increment in `/summary`.

#### Rollback (if needed)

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

---

### Update

Use the `up.sh` script below to update the analytics service’s Node.js base image and standard Caddy build, and to audit npm dependencies.

> [!WARNING]
> A changed image briefly interrupts analytics. The script keeps one rollback image and copies the database before switching. It restores the image if startup or the health check fails. It leaves the database intact, so review any schema changes separately. After a successful deployment it deletes snapshots older than 30 days in `~/page-stats-backup/updates/`. Podman pruning can also remove unrelated stopped containers and unused anonymous volumes owned by this user.

```bash
#!/bin/bash
# Run as the Page Stats user.
set -euo pipefail
umask 077

for cmd in jq flock tar sha256sum; do
    command -v "$cmd" >/dev/null || {
        echo "Missing required command: $cmd" >&2
        exit 1
    }
done

app="$HOME/page-stats"
backups="$HOME/page-stats-backup/updates"
image=localhost/page-stats
unit=page-stats.service
mkdir -p "$backups"
exec 9>"$backups/update.lock"
flock -n 9 || { echo "Another update is running." >&2; exit 1; }

healthy() {
    for attempt in {1..15}; do
        if curl -fsS --max-time 3 http://127.0.0.1:8080/summary |
            jq -e '(.total_views | type) == "number"' >/dev/null; then
            return 0
        fi
        sleep 2
    done
    return 1
}

rollback() {
    echo "Restoring the previous Page Stats image." >&2
    systemctl --user stop "$unit" &&
        podman tag "$image:rollback" "$image:latest" &&
        systemctl --user start "$unit" &&
        healthy || echo "Rollback failed. Check $unit immediately." >&2
}

update_stats() {
    # The container can disappear briefly during a systemd restart.
    for attempt in {1..11}; do
        if old=$(podman container inspect --format '{{.Image}}' page-stats 2>/dev/null) && [[ -n "$old" ]]; then
            break
        fi
        if (( attempt == 11 )); then
            echo "Cannot determine the Page Stats image after 20 seconds. Check $unit." >&2
            return 1
        fi
        sleep 2
    done
    podman build --pull=always -t "$image:node26-candidate" "$app"
    new=$(podman image inspect --format '{{.ID}}' "$image:node26-candidate")
    podman run --rm "$new" node --check server.js
    podman run --rm "$new" node -e '
        require("express");
        const { DatabaseSync } = require("node:sqlite");
        const db = new DatabaseSync(":memory:", { timeout: 5000 });
        db.prepare("SELECT 1").get();
    '
    if [[ "$old" == "$new" ]]; then
        echo "Page Stats is already up to date."
        return
    fi

    podman tag "$old" "$image:rollback"
    snapshot=$(mktemp -d "$backups/data-$(date +%Y%m%d-%H%M%S)-XXXXXX")
    trap rollback EXIT
    systemctl --user stop "$unit"
    cp -a "$app/data" "$snapshot/"
    podman tag "$new" "$image:latest"
    systemctl --user start "$unit"
    healthy
    [[ $(podman container inspect --format '{{.Image}}' page-stats) == "$new" ]]
    trap - EXIT
    echo "Page Stats updated. Database backup saved in $snapshot."
    find "$backups" -maxdepth 1 -type d -name 'data-*' -mtime +30 \
        ! -path "$snapshot" -exec rm -rf -- {} +
}

update_caddy() (
    set -e
    bin=/usr/local/bin/caddy
    current=$("$bin" version | awk '{print $1}')
    release=$(curl -fsSL --max-time 30 https://api.github.com/repos/caddyserver/caddy/releases/latest)
    latest=$(jq -er '.tag_name' <<<"$release")
    echo "Caddy installed $current, latest release $latest"
    [[ "$current" != "$latest" ]] || exit 0
    [[ "$current" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && "$latest" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
    [[ $(printf '%s\n' "$current" "$latest" | sort -V | tail -1) == "$latest" ]] || exit 0
    # Caddy 2.10.2 does not support JSON output here.
    if ! "$bin" list-modules --skip-standard | awk '
        /^[[:space:]]*Non-standard modules: 0$/ { standard++; next }
        /^[[:space:]]*Unknown modules: 0$/ { known++; next }
        NF { unexpected = 1 }
        END { exit !(standard == 1 && known == 1 && !unexpected) }
    '; then
        echo "Cannot confirm a standard Caddy build. Review modules and update manually." >&2
        exit 1
    fi
    case $(uname -m) in
        x86_64) arch=amd64 ;;
        aarch64) arch=arm64 ;;
        *) echo "Unsupported Caddy architecture." >&2; exit 1 ;;
    esac
    asset="caddy_${latest#v}_linux_$arch.tar.gz"
    digest=$(jq -er --arg name "$asset" '.assets[] | select(.name == $name) | .digest' <<<"$release")
    [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
    tmp=$(mktemp -d)
    trap 'rm -rf -- "$tmp"' EXIT
    curl -fsSL --max-time 120 -o "$tmp/release" \
        "https://github.com/caddyserver/caddy/releases/download/$latest/$asset"
    printf '%s  %s\n' "${digest#sha256:}" "$tmp/release" | sha256sum -c -
    tar -xOzf "$tmp/release" caddy > "$tmp/caddy"
    sudo install -m 0755 "$tmp/caddy" "$bin.new"
    trap 'rm -rf -- "$tmp"; sudo rm -f -- "$bin.new"' EXIT
    sudo restorecon "$bin.new"
    [[ $("$bin.new" version | awk '{print $1}') == "$latest" ]]
    sudo -u caddy "$bin.new" validate --config /etc/caddy/Caddyfile
    sudo cp -p "$bin" "$bin.bak"
    sudo mv -f "$bin.new" "$bin"
    trap 'rm -rf -- "$tmp"' EXIT
    if ! sudo restorecon "$bin" || ! sudo systemctl restart caddy; then
        echo "Restoring Caddy $current." >&2
        sudo mv -f "$bin.bak" "$bin"
        sudo restorecon "$bin"
        sudo systemctl restart caddy
        exit 1
    fi
    echo "Caddy updated to $latest."
)

echo "--- Checking Fedora CoreOS deployments ---"
rpm-ostree status
echo "--- Updating Page Stats ---"
update_stats
podman untag "$new" "$image:node26-candidate"

echo "--- Auditing production dependencies ---"
warnings=0
podman run --rm "$image:latest" npm audit --omit=dev || warnings=1

echo "--- Checking Caddy ---"
# Keep errexit inside the subshell and collect its status in the parent.
set +e
update_caddy
status=$?
set -e
if (( status )); then
    echo "Check Caddy before the next update." >&2
    warnings=1
fi

echo "--- Checking the latest CSV export ---"
systemctl --user show backup-stats.service -p Result -p ExecMainExitTimestamp
if [[ $(systemctl --user show backup-stats.service -p Result --value) != success ]] ||
    ! find "$HOME/backups/analytics" -maxdepth 1 -type f -name 'stats-*.csv' \
        -size +0c -mmin -2160 -print -quit | grep -q .; then
    echo "Check backup-stats.service and the last 36 hours of exports." >&2
    warnings=1
fi

echo "--- Reclaiming disk space ---"
sudo journalctl --vacuum-size=200M --vacuum-time=14d
podman system prune -f
podman volume prune -f
if (( warnings )); then
    echo "Maintenance finished with warnings." >&2
    exit 1
fi
echo "Update complete!"
```

The script runs `npm audit` without changing dependencies. Review any proposed dependency changes before rebuilding. If the backup check reports a problem, run `journalctl --user -u backup-stats.service -n 20 --no-pager` and inspect the CSV file.
