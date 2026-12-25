---
title: "Daily Updates on Linux and macOS"
description: "Satisfying the compulsion for daily system updates with a custom bash script for Linux and Docker."
pubDate: 2026-01-07
updateDate: 2026-12-25
tags:
  - GNU/Linux
  - Docker
  - macOS
  - Debian
  - Ubuntu
  - Fedora
  - Fedora CoreOS
  - Homebrew
  - MacPorts
---

There are two types of people: those who never update their software and those who do it every day.

Clearly, I'm the latter. I even perform various update operations daily across different devices: from system-level to application-level. And whenever I'm feeling bored, "update" is absolutely my default unconscious choice. I'm so addicted to updating that I wonder if it's some kind of disease such as compulsive disorder. Perhaps medical or psychological experts have already conducted similar research on this?

Anyway, while updating functions on popular operating systems like iOS, macOS, Android, and Windows has become remarkably straightforward and user-friendly, the process remains less intuitive for Linux systems, particularly when using the command-line interface (CLI). Although users can leverage unattended-upgrades for automated updates, this solution doesn't address all challenges for heavy Docker users.

That's why I need to write an update script to satisfy my perverted desire to update.

---

## Installation and Usage

> [!WARNING]
> The Debian and Fedora scripts automatically approve package changes.
> The container names limit Watchtower updates, but
> [Docker pruning](https://docs.docker.com/engine/manage-resources/pruning/)
> affects the entire host. It deletes all stopped containers and can then
> delete their unused anonymous volumes, including any data stored there.
> Back up anything you need before running the script.

### 1. Create the script file

```bash
sudo nano /usr/local/bin/up.sh
```

### 2. Paste the content from your OS-specific script

[Debian-based Linux](#debian-based-linux), [Fedora/RHEL/CentOS 8+](#fedorarhelcentos-8), or [Fedora CoreOS](#fedora-coreos-automatic-updates-via-zincati) into the file and save it.

### 3. Make the script executable

```bash
sudo chmod +x /usr/local/bin/up.sh
```

### 4. Run the script from anywhere in the terminal

```bash
up.sh
```

---

## Debian-based Linux

```bash
#!/bin/bash
set -euo pipefail

echo "--- Updating system packages ---"
sudo apt-get update
sudo apt-get dist-upgrade -y
sudo apt-get autoremove -y

echo "--- Vacuuming systemd logs ---"
sudo journalctl --vacuum-size=200M --vacuum-time=14d

echo "--- Updating selected Docker containers ---"
# Replace the example names below with your own container names.
sudo docker run --rm --pull=always \
    -v /var/run/docker.sock:/var/run/docker.sock \
    nickfedor/watchtower \
    --run-once --cleanup your-container-1 your-container-2

echo "--- Cleaning up unused Docker resources ---"
sudo docker container prune -f
# Remove -a to prune only dangling images, or keep it to remove all unused images.
sudo docker image prune -a -f
sudo docker volume prune -f
sudo docker network prune -f
sudo docker builder prune -f

echo "Update complete!"
```

[Go back Step 3 to continue](#3-make-the-script-executable)

---

## Fedora/RHEL/CentOS 8+

```bash
#!/bin/bash
set -euo pipefail

echo "--- Updating system packages ---"
sudo dnf upgrade --refresh -y
sudo dnf autoremove -y

echo "--- Vacuuming systemd logs ---"
sudo journalctl --vacuum-size=200M --vacuum-time=14d

echo "--- Updating selected Docker containers ---"
# Replace the example names below with your own container names.
sudo docker run --rm --pull=always \
    -v /var/run/docker.sock:/var/run/docker.sock \
    nickfedor/watchtower \
    --run-once --cleanup your-container-1 your-container-2

echo "--- Cleaning up unused Docker resources ---"
sudo docker container prune -f
# Remove -a to prune only dangling images, or keep it to remove all unused images.
sudo docker image prune -a -f
sudo docker volume prune -f
sudo docker network prune -f
sudo docker builder prune -f

echo "Update complete!"
```

[Go back Step 3 to continue](#3-make-the-script-executable)

---

## Fedora CoreOS (Automatic Updates via Zincati)

**Fedora CoreOS is different**, it uses **Zincati** for fully automatic updates. Unlike traditional Linux distributions, Fedora CoreOS requires **no manual intervention** for system updates.

**How Zincati Works:**

Zincati is the automatic update agent that:

1. **Periodically checks** for new Fedora CoreOS releases from the Cincinnati update server
2. **Automatically downloads and stages** updates in the background (no bandwidth concerns during work hours)
3. **Handles reboots** based on your configured strategy

**Update Strategies:**

Zincati supports different reboot strategies (configured in `/etc/zincati/config.d/`):

- **`immediate`**: Reboots immediately after staging an update (default on Google Cloud Platform)
- **`fleet_lock`**: Coordinates with other nodes to prevent simultaneous reboots (cluster-friendly)
- **`periodic`**: Reboots only during specified time windows (e.g., 2-4 AM on weekends)

You can check your current strategy with:

```bash
systemctl status zincati | grep "update strategy"
```

**Important:** Fedora CoreOS uses `rpm-ostree`, which means updates are **atomic** and **always require a reboot**. The new version is staged as a separate deployment and only becomes active after reboot. This ensures:

- Zero chance of broken updates (either fully applied or not at all)
- Instant rollback capability (previous version remains available)
- No "partially updated" system states

**The Script:**

Since Zincati handles system updates automatically, the script focuses on **checking status** and **updating containers**:

```bash
#!/bin/bash
set -euo pipefail

echo "--- Checking for staged system updates ---"
rpm-ostree status

# Update toolbox container
# After a major version upgrade, the default toolbox
# container won't exist yet. Create it automatically if missing.
echo ""
echo "--- Updating Toolbox Container ---"
if ! toolbox run true 2>/dev/null; then
    echo "Default toolbox container not found. Creating..."
    toolbox create -y
fi

# Upgrade, autoremove dependencies, AND purge the massive DNF download cache
toolbox run sudo dnf upgrade -y
toolbox run sudo dnf autoremove -y
toolbox run sudo dnf clean all

echo ""
echo "--- Vacuuming Systemd Logs ---"
sudo journalctl --vacuum-size=200M --vacuum-time=14d

# Clean up unused Podman resources
echo ""
echo "--- Cleaning up unused Podman resources ---"
# Deletes stopped containers, unused networks, and dangling images
podman system prune -f

# Removes unused volumes specifically (since system prune doesn't include volumes by default)
podman volume prune -f

# Optional deep clean: Removes all unused images, not just dangling ones
# podman image prune -a -f

echo ""
echo "Update complete!"

echo "Note: System updates are managed automatically by Zincati."
```

**Note**: Fedora CoreOS uses Podman by default. For automatic container updates, use [`podman auto-update`](https://docs.podman.io/en/stable/markdown/podman-auto-update.1.html) with containers running inside systemd units and the `io.containers.autoupdate` label. Podman also ships with a `podman-auto-update.timer` that triggers updates daily.

**Cleaning up old toolbox containers after a major version upgrade:**

After Zincati upgrades Fedora CoreOS to a new major version, the script above creates a new toolbox container. The old toolbox container will remain on disk. To check and clean it up:

```bash
toolbox list
```

You'll see something like:

```text
CONTAINER ID  CONTAINER NAME      CREATED      STATUS   IMAGE NAME
a1b2c3d4e5f6  fedora-toolbox-43   3 months ago  running  registry.fedoraproject.org/fedora-toolbox:43
f6e5d4c3b2a1  fedora-toolbox-44   2 minutes ago running  registry.fedoraproject.org/fedora-toolbox:44
```

Your files in `~/` (e.g. `~/backups`, `~/page-stats`) are **not** stored inside the toolbox — toolbox bind-mounts your home directory into the container. Removing an old toolbox only deletes the **packages** installed via `dnf` inside it (Node.js, npm, etc.), not your files.

If you no longer need the old toolbox:

```bash
# Stop and remove the old container
podman stop fedora-toolbox-43
toolbox rm fedora-toolbox-43

# Optionally, remove the old base image to free disk space
podman rmi registry.fedoraproject.org/fedora-toolbox:43
```

[Go back Step 3 to continue](#3-make-the-script-executable)

---

## Bonus: Daily Updates on macOS

### Homebrew

If you are on macOS and want to satisfy your update craving with Homebrew, this single command is all you need for aggressive maintenance:

```bash
brew upgrade && brew autoremove && brew cleanup --prune=all
```

- **brew upgrade**: Upgrades all packages.
- **brew autoremove**: Removes orphan dependencies that are no longer needed.
- **brew cleanup --prune=all**: Aggressively clears the cache to free up maximum disk space, I recommend using it with the 256 GB SSD MacBook Air (that is something only Apple can do).

Also don't forget to disable the analysis:

```bash
brew analytics off
```

To make this even easier, add an alias for the terminal `~/.zshrc`:

```bash
nano ~/.zshrc
```

Add the following line:

```bash
alias bup='brew upgrade && brew autoremove && brew cleanup --prune=all'
```

Then reload your shell:

```bash
source ~/.zshrc
```

Now you can simply type `bup` to update everything that installed from homebrew.

### MacPorts

If you use MacPorts instead of Homebrew, start with these commands to update
the package index, upgrade outdated ports, and remove files that are no longer
needed:

```bash
sudo port selfupdate
sudo port -p -b upgrade outdated
sudo port -b reclaim
```

You can also inspect the ports installed on your Mac:

```bash
port installed requested
port installed
```

#### MacPorts shortcuts in `~/.zshrc`

After trying the basic commands, you can add aliases to `~/.zshrc`:

```bash
nano ~/.zshrc
```

Add these lines:

```bash
alias pup='sudo port selfupdate && sudo port -p -b upgrade outdated; sudo port -b reclaim'
alias pbuild='sudo port -v -s upgrade'
alias pls='port installed requested'
alias pla='port installed'
```

Reload your shell to make the aliases available:

```bash
source ~/.zshrc
```

You can now use `pup` for daily updates and cleanup, `pbuild` for a source
upgrade, `pls` to list requested ports, and `pla` to list all installed ports.
