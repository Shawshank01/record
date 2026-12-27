---
title: "Turn an Old iPhone into a Linux (Swipterm with JIT)"
description: "Run Linux on an iPhone without jailbreaking it, and use Tailscale SSH to log in from your computer."
pubDate: 2026-12-01
tags:
  - JIT
  - iOS
  - GNU/Linux
  - Tailscale
---

Have you ever wanted to bring an old iPhone back to life as a Linux server without jailbreaking it? Well at least I do. UTM SE can run Linux, but its lack of just-in-time compilation (JIT) makes emulation slow. [Swipterm](https://github.com/swipt-automation/Swipterm) gave me a way to run unmodified ARM64 Linux kernels on the phone and log in from my computer over Tailscale.

## Set Up Debian in Swipterm

I installed Swipterm through the TestFlight beta. The project also lists sideloading options in its [installation guide](https://github.com/swipt-automation/Swipterm#installation).

On the **New Container** screen, choose **Debian** and version **13 (Trixie)**.

![jxl hint](/2026-12-01/swipterm-0.jxl)
Choose built-in distros or your own rootfs

Under **Software**, select **Docker** as the only developer tool and leave **SSH** off. I ran into issues with the built-in OpenSSH setup in the beta, so I use Tailscale SSH below.

![jxl hint](/2026-12-01/swipterm-1.jxl)
Recommend Docker only with SSH off

Tap **Create** in the top-right corner. Make yourself a cup of tea, as it will take a few minutes to set up. When it finishes, it opens the new Debian terminal automatically.

![jxl hint](/2026-12-01/swipterm-2.jxl)
Debian running on the iPhone 8 (iOS 16.7.16)

## Connect with Tailscale SSH

Typing cmds on the iPhone gets old quickly. Run Tailscale inside Debian and let it handle SSH on your Tailscale network, known as a tailnet. This setup needs neither an `openssh-server` installation inside Debian nor port forwarding on your local network. Install the [Tailscale client](https://tailscale.com/download) on your computer and sign in before you start.

### Install Tailscale in Debian

In the Swipterm terminal, update the package index, install `curl`, and run the [official Tailscale installer](https://tailscale.com/docs/install/linux).

```bash
sudo apt update && sudo apt install -y curl ca-certificates
curl -fsSL https://tailscale.com/install.sh | sh
tailscale version
```

### Start Tailscale in Userspace Mode

Start `tailscaled` in [userspace networking mode](https://tailscale.com/docs/concepts/userspace-networking) so it can run without a kernel TUN device.

```bash
sudo tailscaled --tun=userspace-networking --statedir=/var/lib/tailscale &
```

The daemon may print logs over the shell prompt. Press Enter to get a fresh prompt, then run `pgrep tailscaled` to check that the process is running.

### Sign In and Enable Tailscale SSH

```bash
sudo tailscale up --ssh
```

Open the authentication URL in a browser and sign in with the same Tailscale account you use on your computer. Once Debian has joined the tailnet, find its Tailscale IPv4 address.

```bash
tailscale ip -4
```

### Log In from Your Computer

Open your favourite terminal client and connect on the default SSH port. Replace the example address with the address from the previous step.

```bash
ssh iphone@100.xxx.xxx.xxx
```

Tailscale handles authentication, so you can sign in without a Debian password or an SSH key. If your tailnet uses check mode, Tailscale may ask you to verify your identity in a browser. If you have customised your tailnet policy, make sure it allows both network access to TCP port 22 and SSH access to the Debian account. [Tailscale SSH documentation](https://tailscale.com/docs/features/tailscale-ssh)

For the first connection, keep Swipterm open on the iPhone. If you want to leave the app while keeping Debian reachable, Swipterm documents a [background mode](https://github.com/swipt-automation/Swipterm#run-in-the-background) you can enable with `swipterm caffeinate`.

## Bonus

### Transfer Files to Debian with Taildrop

[Taildrop](https://tailscale.com/docs/features/taildrop) lets you send files between your devices on the same tailnet. You can easily send files from your computer by dropping them into the Tailscale client.

![jxl hint](/2026-12-01/tailscale-drop.jxl)

On Linux, incoming files wait in the Taildrop inbox until you retrieve them. The `tailscale file get` command requires a destination directory. Use `.` for the current directory, then run `ls -la` to see what arrived.

```bash
sudo tailscale file get .
```

Files retrieved with `sudo` are owned by `root`. To edit a received file as your regular user, change ownership of that file. Replace `example.pdf` with its actual name.

```bash
sudo chown "$(id -un):$(id -gn)" -- "$HOME/Downloads/example.pdf"
```

#### Receive Files Without Sudo

Set your Debian account as the [Tailscale operator](https://tailscale.com/docs/reference/troubleshooting/linux/linux-operator-permission). This grants the account permission to manage the local Tailscale daemon. After this one-time setup, run `file get` as your regular user so the files belong to you.

```bash
sudo tailscale set --operator="$(id -un)"
tailscale file get .
```

#### Save Incoming Files Automatically

Once your account is the operator, add [`--loop`](https://tailscale.com/docs/reference/tailscale-cli#file) to keep the receiver running and save files to `~/Downloads` as they arrive.

```bash
mkdir -p "$HOME/Downloads"
tailscale file get --loop "$HOME/Downloads"
```

Keep the command running in a Swipterm tab, or press Ctrl+C to stop it. On a Linux installation that runs systemd, you can configure the same command as a service running under your regular account.

### Send Files from Debian to Computer

Keep Tailscale running on both devices and sign in with the same account. In Swipterm or your SSH session, list the devices that can receive files. [Tailscale CLI reference](https://tailscale.com/docs/reference/tailscale-cli#file)

```bash
tailscale file cp --targets
```

Send a file using the computer’s device name or Tailscale IPv4 address from the list. Replace `./example.pdf` with the file’s path and `my-computer` with your destination. Keep the trailing colon.

```bash
tailscale file cp ./example.pdf my-computer:
```

On macOS and current Windows clients, open **Downloads** to find the file. On a Linux desktop, open a terminal there and retrieve it with `sudo tailscale file get .` from the directory where you want to save it.
