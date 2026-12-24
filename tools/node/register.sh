#!/usr/bin/env bash
# Prepares the two registration transactions: the stake, and the second (post-quantum) key.
# Xeris's own tool signs them on this server and prints a command that sends each one.
# This script never sends them. You read each command, then run it yourself.
set -euo pipefail
. "$(dirname "$0")/conf.sh"
check_conf
[ "$(id -u)" = 0 ] || die "run it with sudo"
[ ${#PROBLEM[@]} = 0 ] || die "${PROBLEM[0]}"
if [ "$NETWORK" = mainnet ] && [ -z "$APPROVAL" ]; then die "mainnet staking needs written approval from Xeris first"; fi
[ -x /usr/local/bin/xrs-wallet ] || die "run setup.sh first"
DATA=${XRS_DATA:-/var/lib/twax-xrs}; KEY=keypair.json; [ "$NETWORK" = mainnet ] && KEY=keypair_mainnet.json
[ -f "$DATA/$KEY" ] || die "the node hasn't made its key yet. Start it first"
COMPARE="http://$SEED:50008"; [ "$NETWORK" = mainnet ] && COMPARE=https://explorer-api.xerisweb.com
H=$(XRS_COMPARE=$COMPARE XRS_DATA=$DATA "$HERE/health.sh" || true); echo "$H"
grep -q "Caught up with the network" <<< "$H" || die "the node must catch up with the network before you stake"
echo; echo "Network: $NETWORK. Stake: $STAKE_XRS XRS, plus a small fee."
echo "Unstaking takes about 7 days. Running two nodes with the same key costs 10% of the stake."
echo "Have you backed up the keys, and is the XRS in this node's address?"
read -rp "Type $STAKE_XRS to prepare the transactions: " A; [ "$A" = "$STAKE_XRS" ] || die "nothing was prepared"
cd "$DATA"
echo; echo "1. STAKE. Check it, then run the command it prints:"; runuser -u xrs -- /usr/local/bin/xrs-wallet stake "$KEY" "$STAKE_XRS"
echo; echo "2. SECOND KEY. Run this one only after the first is confirmed:"; runuser -u xrs -- /usr/local/bin/xrs-wallet pq-register "$KEY"
echo; echo "Nothing has been sent by this script. Afterwards, add the node's public address on the dashboard's Validator page."
