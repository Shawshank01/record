---
title: "Daily Updates on Linux and macOS"
description: "Satisfying the compulsion for daily system updates with a custom bash script for Linux and Docker."
pubDate: 2026-01-07
updateDate: 2026-12-26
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
  - Podman
  - Shell Script
---

There are two types of people: those who never update their software and those who do it every day.

Clearly, I'm the latter. I even perform various update operations daily across different devices: from system-level to application-level. And whenever I'm feeling bored, "update" is absolutely my default unconscious choice. I'm so addicted to updating that I wonder if it's some kind of disease such as compulsive disorder. Perhaps medical or psychological experts have already conducted similar research on this?

Anyway, while updating functions on popular operating systems like iOS, macOS, Android, and Windows has become remarkably straightforward and user-friendly, the process remains less intuitive for Linux systems, particularly when using the command-line interface (CLI). Although users can leverage unattended-upgrades for automated updates, this solution doesn't address all challenges for heavy Docker users.

That's why I need to write an update script to satisfy my perverted desire to update.

---

## Installation and Usage

> [!WARNING]
> The Debian and Fedora scripts automatically approve package changes. The container names limit Watchtower updates, but [Docker pruning](https://docs.docker.com/engine/manage-resources/pruning/) affects the entire host. It deletes all stopped containers and can then delete their unused anonymous volumes, including any data stored there. Back up anything you need before running the script.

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

[Zincati](https://coreos.github.io/zincati/) checks for Fedora CoreOS updates and stages them automatically. The host boots into the new deployment at the next reboot, according to your Zincati strategy. I use `up.sh` to check the deployment status, update containers and reclaim disk space.

### Fedora CoreOS maintenance script

Run `up.sh` as the user who owns the containers. You can use it without Quadlet or Toolbox. If no containers are configured for updates, `podman auto-update` has nothing to do and the script continues to cleanup.

> [!WARNING]
> Pruning applies to the whole user's Podman storage. It can remove stopped containers, including stopped Toolboxes, and then delete unused anonymous volumes. Save anything important before running these commands.

```bash
#!/bin/bash
set -euo pipefail

echo "--- Checking Fedora CoreOS deployments ---"
rpm-ostree status
systemctl is-active zincati.service

echo "--- Vacuuming systemd logs ---"
sudo journalctl --vacuum-size=200M --vacuum-time=14d

echo "--- Updating selected Podman containers ---"
podman auto-update

echo "--- Cleaning up unused Podman resources ---"
podman system prune -f
podman volume prune -f
# Optional deep clean. This also removes unused tagged rollback images.
# podman image prune -a -f

echo "Update complete!"
```

[Go back Step 3 to continue](#3-make-the-script-executable)

### Enabling automatic container updates (optional)

Choose one of the following options for each container. Both examples run Nginx on `127.0.0.1:8081` as a regular user. Use your own fully qualified image name, including the registry and tag, and adjust the port mapping to suit your application.

#### Option 1: Quadlet (recommended for new containers)

Fedora CoreOS includes [Quadlet](https://docs.podman.io/en/stable/markdown/podman-systemd.unit.5.html) with Podman. It generates systemd services from `.container` files. There is nothing extra to install.

For rootless containers, look in `~/.config/containers/systemd/`. If you already have a Quadlet file, add `AutoUpdate=registry` under its existing `[Container]` heading. Otherwise, create one for Nginx.

```bash
mkdir -p ~/.config/containers/systemd
nano ~/.config/containers/systemd/nginx.container
```

```ini
[Container]
ContainerName=nginx
Image=docker.io/library/nginx:alpine
AutoUpdate=registry
PublishPort=127.0.0.1:8081:80

[Service]
Restart=always

[Install]
WantedBy=default.target
```

Reload systemd to generate `nginx.service`, then start it or restart it if it is already running. Make future edits in `nginx.container`.

```bash
systemctl --user daemon-reload
systemctl --user restart nginx.service
```

#### Option 2: Existing Podman systemd services

If you wrote a systemd unit that runs `podman run`, you can keep it. Use `systemctl --user cat nginx.service` to find the unit file, replacing `nginx.service` with your service name. For example, I would edit this file:

```bash
nano ~/.config/systemd/user/nginx.service
```

Keep your existing ports, volumes and other application settings. Add `Environment=PODMAN_SYSTEMD_UNIT=%n` under `[Service]` so Podman knows which unit to restart. Add `--label io.containers.autoupdate=registry` before the image name in `ExecStart`. The unit must recreate the container from the image on each restart. Here is a complete example.

```ini
[Unit]
Description=Nginx web server

[Service]
Environment=PODMAN_SYSTEMD_UNIT=%n
Restart=always
ExecStart=/usr/bin/podman run --rm --replace --name nginx \
    --label io.containers.autoupdate=registry \
    -p 127.0.0.1:8081:80 \
    docker.io/library/nginx:alpine
ExecStop=/usr/bin/podman stop -t 10 nginx

[Install]
WantedBy=default.target
```

Reload and restart the service once to apply the label.

```bash
systemctl --user daemon-reload
systemctl --user restart nginx.service
```

#### Check for updates

With either option, preview updates without restarting any containers.

```bash
podman auto-update --dry-run
```

Each time you run `up.sh`, [Podman](https://docs.podman.io/en/stable/markdown/podman-auto-update.1.html) checks the configured images once. When the registry has a new image for the same tag, Podman pulls it and restarts the corresponding systemd unit. No timer is required.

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

If you use MacPorts instead of Homebrew, start with these commands to update the package index, upgrade outdated ports, and remove files that are no longer needed:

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

You can now use `pup` for daily updates and cleanup, `pbuild` for a source upgrade, `pls` to list requested ports, and `pla` to list all installed ports.
