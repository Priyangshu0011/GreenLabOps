#!/bin/sh
set -eu

if [ -f /run/secrets/lab_id_ed25519 ]; then
  cp /run/secrets/lab_id_ed25519 /tmp/lab_id_ed25519
  chmod 0600 /tmp/lab_id_ed25519
fi

exec ansible-playbook "$@"
