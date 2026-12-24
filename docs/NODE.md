# Running a Xeris node for TWAX

**Status: ready to use, not used yet.** The scripts were checked for errors and for refusing unsafe input. The whole setup was rehearsed with stand-in programs. It has not run a real node, because the node's source (`github.com/ZZachWWins/xeriscointestnet`, linked from the official docs) is not public. Everything below comes from https://xerisweb.com/docs/node, read on 24 December 2026. Read that page again before you start.

## Before you spend money

1. **Mainnet is closed.** Only three fixed producers can run there. Any other key is refused at start.
2. Get these from Xeris in writing: approval, the program or its source, its version and checksum, the server size, and the stake.
3. Practise on **testnet** first. The producer list doesn't apply there. You need 1,000 testnet XRS plus fees, and there is no faucet, so ask Xeris.

## Server

Xeris hasn't published a recommended size. The node can use up to 512 GiB of disk while catching up, by default, so ask before you rent. Use Ubuntu LTS or Debian with a fixed IPv4 address, and sign in with SSH keys, not passwords.

| Port | What | Open to the internet? |
| --- | --- | --- |
| your SSH port | You | Yes, rate limited |
| 4000 | Other nodes | Yes |
| 56001 | Node RPC | **No** |
| 50008 | Explorer | **No.** It listens on every address, so the firewall must block it |

If your provider has its own firewall page, set the same rules there too.

## Install

Everything Xeris sends goes in one file. Everything else is one command.

```
cd tools/node
cp xeris.conf.example xeris.conf     # fill in what Xeris sent
./setup.sh --check                   # lists what is still missing. Changes nothing
sudo ./setup.sh                      # checks, builds if needed, installs, starts, connects the dashboard
./health.sh
sudo ./backup.sh /media/usb
sudo ./register.sh                   # after it has caught up: prepares the stake and the second key
```

| Script | What it does |
| --- | --- |
| `setup.sh` | Refuses to start until the program matches Xeris's checksum. For mainnet it also needs the approval and the producer list. Builds from source only at the exact approved commit |
| `install.sh` | Used by `setup.sh`. Makes a user with no login, closes the private ports, sets restart limits |
| `register.sh` | Won't run until the node has caught up. Xeris's tool prints the two commands. **You send them, the script never does** |
| `report.sh` | Sends the server's health to the dashboard every 2 minutes |

If SSH isn't on port 22, set `SSH_PORT` first, or the firewall will lock you out.

## Every day

| Do this | Command |
| --- | --- |
| Status | `systemctl status twax-xrs-node` and `./tools/node/health.sh` |
| Logs | `journalctl -u twax-xrs-node -f` |
| Stop or start | `sudo systemctl stop twax-xrs-node` or `start` |
| Back up the keys | `sudo ./tools/node/backup.sh /media/usb` |

It restarts by itself after a crash, at most 5 times in 10 minutes, then stays off so you can look.

## Keys

The node has two sets: `keypair.json` and `dilithium3_*.bin`. Both live in `/var/lib/twax-xrs`. Back up both, encrypted, in two places, and test the backup. Never put them in GitHub, a chat, a screenshot or this website.

**Never run two nodes with the same keys.** Signing two blocks for the same slot costs 10% of the stake.

## Upgrade and go back

1. Back up the keys and read the release notes.
2. Stop the node, then run `install.sh` again with the new program and checksum.
3. Start it and run `health.sh`.
4. If it fails: stop it, `sudo mv /usr/local/bin/xrs-node.previous /usr/local/bin/xrs-node`, and start it.

## If something goes wrong

| Problem | Do this |
| --- | --- |
| Not running | Read the last 50 log lines. Don't loop restarts |
| Behind the network | Check disk space, the clock and port 4000 |
| Disk above 85% | Add space before it fills |
| Server may be hacked | Turn it off from the provider's page, keep a copy of the disk, unstake from a clean computer, make new keys on a new server, tell Xeris |

## Connecting it to the dashboard

1. On the dashboard's **Validator** page, press **Make a server key** and copy it.
2. `setup.sh` asks for it. The first figures appear within 2 minutes.
3. After registering, press **Add validator address** and paste the node's public address.

You then see whether the node is running, connected and caught up, plus processor, memory and disk. You get an alert if it goes quiet for 10 minutes, stops, falls behind, or runs low on disk. If the server may be hacked, press **Disconnect**.
