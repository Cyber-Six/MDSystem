#!/usr/bin/env bash
set -euo pipefail

repo=$(git rev-parse --show-toplevel)
expected_repo="$HOME/srv/source/MDSystem"
if [[ "$repo" != "$expected_repo" ]]; then
  printf 'Run this from %s on Raspy.\n' "$expected_repo" >&2
  exit 1
fi

umask 077
install -d -m 700 "$repo/.deploy/tools" "$repo/.deploy/config" "$HOME/.config/systemd/user"
install -m 700 "$repo/scripts/raspy/mdsystem-pull.py" "$repo/.deploy/tools/mdsystem-pull.py"
for unit in mdsystem-pull.service mdsystem-pull.timer; do
  install -m 644 "$repo/scripts/raspy/$unit.in" "$HOME/.config/systemd/user/$unit"
done
systemctl --user daemon-reload
printf 'Installed the MDSystem puller and timer. See Docs/operations/raspy-pull.md for setup and verification.\n'
