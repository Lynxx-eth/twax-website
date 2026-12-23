#!/usr/bin/env bash
# Checks the node on this server. Exit code 0 = fine, 1 = something needs attention.
# "Running" is not the same as "synced" or "a validator", so each is checked on its own.
set -uo pipefail
BAD=0; ok() { echo "OK       $*"; }; bad() { echo "PROBLEM  $*"; BAD=1; }; unk() { echo "UNKNOWN  $*"; }
RPC=http://127.0.0.1:56001; EXP=http://127.0.0.1:50008; DATA=${XRS_DATA:-/var/lib/twax-xrs}
get() { curl -fsS -m 8 "$1" 2>/dev/null; }
num() { grep -oE "\"$1\":[0-9]+" | head -1 | grep -oE '[0-9]+$'; }
if systemctl is-active --quiet twax-xrs-node; then ok "The program is running"; else bad "The program is not running. See: journalctl -u twax-xrs-node -n 50"; fi
if get "$RPC/health" | grep -q '"ok"'; then ok "The node answers"; else bad "The node doesn't answer on port 56001"; fi
H=$(get "$EXP/v2/stats" | num block_height)
if [ -n "${H:-}" ]; then ok "Block height $H"; else unk "Block height can't be read"; fi
if [ -n "${XRS_COMPARE:-}" ]; then
  N=$(get "$XRS_COMPARE/v2/stats" | num block_height)
  if [ -z "${N:-}" ] || [ -z "${H:-}" ]; then unk "Can't compare with the network"; elif [ $((N - H)) -gt 30 ]; then bad "Behind the network by $((N - H)) blocks"; else ok "Caught up with the network"; fi
else unk "Not compared with the network. Set XRS_COMPARE to a trusted Xeris explorer address"; fi
if [ -n "${XRS_ADDRESS:-}" ]; then
  S=$(get "$RPC/stake/$XRS_ADDRESS"); if [ -z "$S" ]; then unk "Validator status can't be read"; elif echo "$S" | grep -q '"isValidator":true'; then ok "Registered as a validator"; else unk "Not registered as a validator"; fi
fi
USED=$(df --output=pcent "$DATA" 2>/dev/null | tail -1 | tr -dc 0-9)
if [ -z "${USED:-}" ]; then unk "Disk use can't be read"; elif [ "$USED" -ge 85 ]; then bad "Disk is $USED% full"; else ok "Disk is $USED% full"; fi
MEM=$(awk '/MemTotal/{t=$2}/MemAvailable/{a=$2}END{printf "%d",(t-a)*100/t}' /proc/meminfo)
if [ "$MEM" -ge 90 ]; then bad "Memory is $MEM% used"; else ok "Memory is $MEM% used"; fi
for f in "$DATA"/keypair*.json "$DATA"/dilithium3_sk.bin; do [ -e "$f" ] || continue; [ "$(stat -c %a "$f")" = 600 ] && ok "$(basename "$f") is private" || bad "$(basename "$f") can be read by others. Run: chmod 600"; done
if command -v timedatectl >/dev/null && [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = no ]; then bad "The clock isn't synced. Run: timedatectl set-ntp true"; fi
exit $BAD
