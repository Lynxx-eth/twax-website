#!/usr/bin/env bash
# One command to set up the TWAX node once Xeris has sent its details. Fill in xeris.conf first.
#   ./setup.sh --check    what is still missing. Changes nothing.
#   sudo ./setup.sh       checks, builds if needed, installs, starts, and connects to the dashboard.
# It never stakes, sends or prints a key. Staking is a separate step: register.sh
set -euo pipefail
. "$(dirname "$0")/conf.sh"
check_conf
echo "TWAX node, $NETWORK"
[ -f "$CONF" ] || echo "NOTE     No xeris.conf yet. Copy xeris.conf.example to xeris.conf"
for x in "${WAITING[@]}"; do echo "WAITING  $x"; done
for x in "${PROBLEM[@]}"; do echo "PROBLEM  $x"; done
READY=$([ ${#WAITING[@]} = 0 ] && [ ${#PROBLEM[@]} = 0 ] && echo yes || echo no)
if [ "${1:-}" = --check ]; then [ $READY = yes ] && echo "READY    Everything needed is here. Run: sudo ./setup.sh"; [ $READY = yes ]; exit; fi
[ $# = 0 ] || die "unknown option $1"
[ $READY = yes ] || die "the items above come first. Nothing was changed"
[ "$(id -u)" = 0 ] || die "run it with sudo"

if [ -n "$NODE_SOURCE" ]; then
  # Built by your normal user, never as root, and only from the exact version Xeris approved.
  U=${SUDO_USER:-}; [ -n "$U" ] && [ "$U" != root ] || die "to build from source, run this with sudo from a normal user"
  as() { runuser -u "$U" -- bash -lc 'cd "$1" && shift && "$@"' _ "$NODE_SOURCE" "$@"; }
  [ "$(as git rev-parse HEAD)" = "$NODE_COMMIT" ] || die "the source folder is not at the approved commit $NODE_COMMIT"
  [ -z "$(as git status --porcelain --untracked-files=no)" ] || die "the source code has been changed since that commit"
  as cargo build --release --locked
  NODE_PROGRAM=$NODE_SOURCE/target/release/xrs-node; WALLET_PROGRAM=$NODE_SOURCE/target/release/wallet
  NODE_SHA256=$(sha256sum "$NODE_PROGRAM" | cut -d' ' -f1); WALLET_SHA256=$(sha256sum "$WALLET_PROGRAM" | cut -d' ' -f1)
fi
echo "${WALLET_SHA256,,}  $WALLET_PROGRAM" | sha256sum -c --quiet - || die "the staking tool doesn't match its checksum. Nothing was installed"
ARGS=(--binary "$NODE_PROGRAM" --sha256 "$NODE_SHA256" --seed "$SEED" --ssh-port "$SSH_PORT")
if [ "$NETWORK" = mainnet ]; then ARGS+=(--mainnet --xeris-approved-in-writing); export XRS_FEDERATED_PRODUCERS=$PRODUCERS; fi
"$HERE/install.sh" "${ARGS[@]}"
install -o root -g root -m 0755 "$WALLET_PROGRAM" /usr/local/bin/xrs-wallet

# Health reports to the dashboard. The key comes from the Validator page and can only send reports.
KEY=${REPORT_KEY:-}
if [ -z "$KEY" ] && [ -t 0 ]; then read -rsp "Server key from the dashboard's Validator page (Enter to skip): " KEY; echo; fi
if [ -n "$KEY" ]; then
  [[ "$KEY" =~ ^[A-Za-z0-9_-]{32,64}$ ]] || die "that server key doesn't look right. Copy it again"
  COMPARE="http://$SEED:50008"; [ "$NETWORK" = mainnet ] && COMPARE=https://explorer-api.xerisweb.com
  (umask 077; printf 'authorization: Bearer %s\n' "$KEY" > /etc/twax-xrs/report.header)
  printf 'NET=%s\nXRS_COMPARE=%s\nREPORT_URL=%s/api/node\n' "$NETWORK" "$COMPARE" "$DASHBOARD" > /etc/twax-xrs/report.env
  chown root:xrs /etc/twax-xrs/report.header /etc/twax-xrs/report.env; chmod 0640 /etc/twax-xrs/report.header /etc/twax-xrs/report.env
  install -o root -g root -m 0755 "$HERE/report.sh" /usr/local/bin/twax-node-report
  install -o root -g root -m 0644 "$HERE/twax-node-report.service" "$HERE/twax-node-report.timer" /etc/systemd/system/
fi
systemctl daemon-reload
systemctl enable --now twax-xrs-node
[ -z "$KEY" ] || systemctl enable --now twax-node-report.timer
echo "Started. Give it a minute, then:"
echo "  1. ./health.sh"
echo "  2. sudo ./backup.sh /path/to/usb"
echo "  3. When it has caught up with the network: sudo ./register.sh"
