#!/usr/bin/env bash
# Makes one encrypted backup of the node's keys. You choose the passphrase, and gpg asks for it.
#   sudo ./backup.sh /media/usb
# Never store the passphrase next to the file. Never run two nodes with the same keys: that gets you slashed.
set -euo pipefail
umask 077
TO=${1:?Give a folder to save the backup in, like a USB drive}
SRC=${XRS_DATA:-/var/lib/twax-xrs}
[ -d "$TO" ] || { echo "Stopped: $TO is not a folder" >&2; exit 1; }
command -v gpg >/dev/null || { echo "Stopped: install gnupg first" >&2; exit 1; }
cd "$SRC"; shopt -s nullglob; F=(keypair*.json dilithium3_*.bin)
[ ${#F[@]} -gt 0 ] || { echo "Stopped: no keys found in $SRC" >&2; exit 1; }
OUT="$TO/twax-node-keys-$(date -u +%Y%m%d-%H%M%S).tar.gpg"
tar -cf - -- "${F[@]}" | gpg --symmetric --cipher-algo AES256 --no-symkey-cache --output "$OUT" ${GPG_EXTRA:-}
echo "Saved ${#F[@]} files to $OUT"
echo "Test it now: gpg -d '$OUT' | tar -tf -"
