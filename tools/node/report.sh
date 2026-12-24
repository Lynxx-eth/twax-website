#!/usr/bin/env bash
# Sends this server's health to the TWAX dashboard. Numbers only: no keys, addresses or logs.
set -uo pipefail
RPC=${XRS_RPC:-http://127.0.0.1:56001}; EXP=${XRS_EXPLORER:-http://127.0.0.1:50008}; DATA=${XRS_DATA:-/var/lib/twax-xrs}; HEADER=${REPORT_HEADER:-/etc/twax-xrs/report.header}
: "${REPORT_URL:?}" "${NET:?}"
get() { curl -fsS -m 8 "$1" 2>/dev/null; }
height() { local v; v=$(get "$1/v2/stats" | grep -oE '"block_height": ?[0-9]+' | head -1 | grep -oE '[0-9]+$'); echo "${v:-null}"; }
cpu() { awk '/^cpu /{t=0; for(i=2;i<=9;i++) t+=$i; print t, $5+$6}' /proc/stat; }
RUN=false; systemctl is-active --quiet twax-xrs-node 2>/dev/null && RUN=true
OK=false; get "$RPC/health" | grep -q '"ok"' && OK=true
read -r T0 I0 < <(cpu); sleep 1; read -r T1 I1 < <(cpu)
CPU=$(( T1 > T0 ? 100 - (100 * (I1 - I0)) / (T1 - T0) : 0 ))
MEM=$(awk '/MemTotal/{t=$2}/MemAvailable/{a=$2}END{printf "%d",(t-a)*100/t}' /proc/meminfo)
DISK=$(df --output=pcent "$DATA" 2>/dev/null | tail -1 | tr -dc 0-9); DISK=${DISK:-null}
UP=null; S=$(systemctl show twax-xrs-node -p ActiveEnterTimestampMonotonic --value 2>/dev/null || true)
if [ $RUN = true ] && [[ "$S" =~ ^[1-9][0-9]*$ ]]; then UP=$(( $(cut -d. -f1 /proc/uptime) - S / 1000000 )); [ "$UP" -ge 0 ] || UP=null; fi
KEYS=null; for f in "$DATA"/keypair*.json "$DATA"/dilithium3_sk.bin; do [ -e "$f" ] || continue; [ $KEYS = null ] && KEYS=true; [ "$(stat -c %a "$f")" = 600 ] || KEYS=false; done
REF=null; [ -n "${XRS_COMPARE:-}" ] && REF=$(height "$XRS_COMPARE")
printf '{"net":"%s","running":%s,"rpc":%s,"height":%s,"ref":%s,"cpu":%s,"mem":%s,"disk":%s,"up":%s,"keys":%s}' "$NET" $RUN $OK "$(height "$EXP")" "$REF" "$CPU" "$MEM" "$DISK" "$UP" $KEYS |
  curl -fsS -m 15 -X POST -H "@$HEADER" -H 'content-type: application/json' --data-binary @- "$REPORT_URL"
