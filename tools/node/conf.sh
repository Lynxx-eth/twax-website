# Reads xeris.conf safely: it is treated as text and never run as a program.
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
CONF=${XERIS_CONF:-$HERE/xeris.conf}
NETWORK=testnet; NODE_PROGRAM=; NODE_SHA256=; WALLET_PROGRAM=; WALLET_SHA256=; NODE_SOURCE=; NODE_COMMIT=; PRODUCERS=; APPROVAL=; STAKE_XRS=1000; SEED=138.197.116.81; SSH_PORT=22; DASHBOARD=https://twax-website.vercel.app
die() { echo "Stopped: $*" >&2; exit 1; }
if [ -f "$CONF" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%$'\r'}
    [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
    [[ "$line" =~ ^([A-Z0-9_]+)=(.*)$ ]] || die "this line in xeris.conf can't be read: $line"
    k=${BASH_REMATCH[1]}; v=${BASH_REMATCH[2]}; v=${v%\"}; v=${v#\"}
    case "$k" in
      NETWORK|NODE_PROGRAM|NODE_SHA256|WALLET_PROGRAM|WALLET_SHA256|NODE_SOURCE|NODE_COMMIT|PRODUCERS|APPROVAL|STAKE_XRS|SEED|SSH_PORT|DASHBOARD) printf -v "$k" '%s' "$v";;
      *) die "xeris.conf has an unknown setting: $k";;
    esac
  done < "$CONF"
fi
WAITING=(); PROBLEM=()
sum_ok() { [[ "$1" =~ ^[0-9a-fA-F]{64}$ ]]; }
check_conf() {
  [ "$NETWORK" = testnet ] || [ "$NETWORK" = mainnet ] || PROBLEM+=("NETWORK must be testnet or mainnet")
  if [ -n "$NODE_SOURCE" ]; then
    [ -d "$NODE_SOURCE/.git" ] || PROBLEM+=("NODE_SOURCE is not a folder with the Xeris source code")
    [[ "$NODE_COMMIT" =~ ^[0-9a-f]{40}$ ]] || WAITING+=("The exact source version (commit) Xeris approved: NODE_COMMIT")
  elif [ -z "$NODE_PROGRAM" ]; then WAITING+=("The node program: NODE_PROGRAM, or its source code: NODE_SOURCE")
  else
    [ -f "$NODE_PROGRAM" ] || PROBLEM+=("NODE_PROGRAM: there is no file at $NODE_PROGRAM")
    if [ -z "$NODE_SHA256" ]; then WAITING+=("The node program's checksum: NODE_SHA256"); elif ! sum_ok "$NODE_SHA256"; then PROBLEM+=("NODE_SHA256 must be 64 letters and numbers"); fi
    if [ -z "$WALLET_PROGRAM" ]; then WAITING+=("The staking tool: WALLET_PROGRAM and WALLET_SHA256")
    else [ -f "$WALLET_PROGRAM" ] || PROBLEM+=("WALLET_PROGRAM: there is no file at $WALLET_PROGRAM"); sum_ok "$WALLET_SHA256" || WAITING+=("The staking tool's checksum: WALLET_SHA256"); fi
  fi
  if [ "$NETWORK" = mainnet ]; then
    [ -n "$APPROVAL" ] || WAITING+=("Written approval from Xeris: APPROVAL")
    if [ -z "$PRODUCERS" ]; then WAITING+=("The producer list with TWAX in it: PRODUCERS")
    else
      local list n=0 p; IFS=, read -ra list <<< "$PRODUCERS"
      for p in "${list[@]}"; do n=$((n + 1)); [[ "$p" =~ ^[1-9A-HJ-NP-Za-km-z]{32,44}@[0-9]{1,3}(\.[0-9]{1,3}){3}:[0-9]{1,5}$ ]] || PROBLEM+=("PRODUCERS: entry $n must look like publickey@ip:port"); done
    fi
  fi
  [[ "$STAKE_XRS" =~ ^[0-9]+$ ]] && [ "$STAKE_XRS" -ge 1000 ] || PROBLEM+=("STAKE_XRS must be a whole number, 1000 or more")
  [[ "$SSH_PORT" =~ ^[0-9]+$ ]] || PROBLEM+=("SSH_PORT must be a number")
  [[ "$DASHBOARD" =~ ^https://[a-z0-9.-]+$ ]] || PROBLEM+=("DASHBOARD must be the site's https address, with nothing after it")
}
