# Running a Xeris node for TWAX

**Status: ready to use, not used yet.** The scripts were checked for errors and for refusing unsafe input. They have not run a real node, because the node's source (`github.com/ZZachWWins/xeriscointestnet`, linked from the official docs) is not public. Everything below comes from https://xerisweb.com/docs/node, read on 23 December 2026. Read that page again before you start.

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

## Install (testnet)

```
sudo ./tools/node/install.sh --binary ./xrs-node --sha256 <checksum from Xeris>
sudo systemctl enable --now twax-xrs-node
./tools/node/health.sh
```

If SSH isn't on port 22, add `--ssh-port`, or the firewall will lock you out. The script makes a user with no login, checks the program's checksum, closes the private ports and sets restart limits. For mainnet it also needs `--mainnet --xeris-approved-in-writing` and the producer list.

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

Set `TWAX_VALIDATOR_ADDRESS` (the public address) in Vercel. The Validator page then checks registration, approval and blocks made. Showing processor, memory and disk needs a small reporting service on the server. Build that when the server exists.
