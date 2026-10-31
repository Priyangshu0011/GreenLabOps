#!/bin/sh
set -eu

: "${LAB_NODE_NAME:?LAB_NODE_NAME is required}"
: "${LAB_SSH_PUBLIC_KEY:?LAB_SSH_PUBLIC_KEY is required}"

mkdir -p /run/sshd /root/.ssh /etc/greenlabops
printf '%s\n' "$LAB_SSH_PUBLIC_KEY" > /root/.ssh/authorized_keys
chmod 0700 /root/.ssh
chmod 0600 /root/.ssh/authorized_keys

printf 'node_name=%s\ndebug=false\n' "$LAB_NODE_NAME" > /etc/greenlabops/lab.conf
printf '%s\n' "$LAB_NODE_NAME" > /etc/greenlabops/identity
chmod 0644 /etc/greenlabops/identity
ssh-keygen -A
/usr/sbin/sshd -t
service greenlab-health start

exec /usr/bin/supervisord -c /etc/supervisor/supervisord.conf
