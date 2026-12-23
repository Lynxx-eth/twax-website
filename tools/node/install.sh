#!/usr/bin/env bash
# Sets up a Xeris node on a fresh Ubuntu or Debian server. Testnet unless you say otherwise.
#   sudo ./install.sh --binary /path/to/xrs-node --sha256 <checksum from Xeris>
# It never prints, copies or uploads a key.
set -euo pipefail
NET=testnet; BIN=; SUM=; SEED=138.197.116.81; APPROVED=no; SSH_PORT=22
die() { echo "Stopped: $*" >&2; exit 1; }
while [ $# -gt 0 ]; do case "$1" in
  --binary) BIN=${2:?}; shift 2;;
  --sha256) SUM=${2:?}; shift 2;;
  --seed) SEED=${2:?}; shift 2;;
  --ssh-port) SSH_PORT=${2:?}; shift 2;;
  --mainnet) NET=mainnet; shift;;
  --xeris-approved-in-writing) APPROVED=yes; shift;;
  *) die "unknown option $1";;
esac; done
[ "$(id -u)" = 0 ] || die "run it with sudo"
[ -f "$BIN" ] || die "give the xrs-node program with --binary"
[[ "$SUM" =~ ^[0-9a-fA-F]{64}$ ]] || die "give the checksum Xeris published with --sha256"
echo "${SUM,,}  $BIN" | sha256sum -c --quiet - || die "the program doesn't match that checksum, so it was not installed"
[[ "$SEED" =~ ^[0-9.]+(:[0-9]+)?$ ]] || die "the seed must be an IPv4 address"
[[ "$SSH_PORT" =~ ^[0-9]+$ ]] || die "the SSH port must be a number"
if [ "$NET" = mainnet ]; then
  [ "$APPROVED" = yes ] || die "mainnet needs written approval from Xeris. Once you have it, add --xeris-approved-in-writing"
  [ -n "${XRS_FEDERATED_PRODUCERS:-}" ] || die "set XRS_FEDERATED_PRODUCERS to the producer list Xeris gave you"
fi
command -v ufw >/dev/null || { apt-get update -q; apt-get install -y -q ufw; }

id xrs >/dev/null 2>&1 || useradd --system --home-dir /var/lib/twax-xrs --shell /usr/sbin/nologin xrs
install -d -o xrs -g xrs -m 0700 /var/lib/twax-xrs /var/lib/twax-xrs/data
install -d -o root -g xrs -m 0750 /etc/twax-xrs
if [ -f /usr/local/bin/xrs-node ]; then cp -p /usr/local/bin/xrs-node /usr/local/bin/xrs-node.previous; fi
install -o root -g root -m 0755 "$BIN" /usr/local/bin/xrs-node

if [ "$NET" = mainnet ]; then ARGS="--mainnet --validator $SEED keypair_mainnet.json ./data"; else ARGS="--validator $SEED keypair.json ./data"; fi
{ echo "XRS_ARGS=$ARGS"; echo "RUST_LOG=info"; [ "$NET" = mainnet ] && echo "XRS_FEDERATED_PRODUCERS=$XRS_FEDERATED_PRODUCERS"; true; } > /etc/twax-xrs/node.env
chown root:xrs /etc/twax-xrs/node.env; chmod 0640 /etc/twax-xrs/node.env

# Only SSH and the node-to-node port are open. 56001 (RPC) and 50008 (explorer) stay closed:
# the explorer listens on every address, so the firewall is what keeps it private.
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw limit "$SSH_PORT/tcp" >/dev/null
ufw allow 4000/tcp >/dev/null
ufw --force enable >/dev/null

HERE=$(cd "$(dirname "$0")" && pwd)
install -o root -g root -m 0644 "$HERE/twax-xrs-node.service" /etc/systemd/system/twax-xrs-node.service
systemctl daemon-reload
echo "Installed for $NET. Nothing is running yet."
echo "Next: sudo systemctl enable --now twax-xrs-node, then ./health.sh, then ./backup.sh"
