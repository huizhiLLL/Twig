#!/bin/bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
[[ $EUID == 0 ]] || { echo "Run as root"; exit 1; }
ARCHIVE=${1:?release archive required}
RELEASE=${2:?full commit id required}
[[ $RELEASE =~ ^[a-f0-9]{7,40}$ ]] || { echo "Invalid release id"; exit 1; }
id twig-mcp >/dev/null 2>&1 || useradd --system --user-group --home-dir /var/lib/twig-server-mcp --shell /usr/sbin/nologin twig-mcp
install -d -o root -g root -m 755 /opt/twig-server-mcp /opt/twig-server-mcp/releases
install -d -o root -g twig-mcp -m 750 /etc/twig-server-mcp
install -d -o root -g root -m 700 /var/log/twig-server-mcp/audit /var/lib/twig-server-mcp/backups
install -d -o root -g twig-mcp -m 2750 /var/lib/twig-server-mcp/snapshot
install -d -o twig-mcp -g twig-mcp -m 700 /var/lib/twig-server-mcp/oauth
DEST=/opt/twig-server-mcp/releases/$RELEASE
if [[ -e $DEST ]]; then echo "Release already exists"; exit 1; fi
install -d -o root -g root -m 755 "$DEST"
tar -xzf "$ARCHIVE" -C "$DEST" --no-same-owner --no-same-permissions
chown -R root:root "$DEST"
/usr/bin/npm ci --prefix "$DEST" --omit=dev --ignore-scripts --no-audit --no-fund
/usr/bin/node --check "$DEST/server.mjs"
/usr/bin/python3 -I -c 'import sys; compile(open(sys.argv[1],"rb").read(),"admin.py","exec")' "$DEST/admin.py"
for cli in twig-login twig-stop; do
  /bin/sh -n "$DEST/deploy/$cli"
  if [[ -e /usr/local/bin/$cli || -L /usr/local/bin/$cli ]]; then
    [[ -f /usr/local/bin/$cli && ! -L /usr/local/bin/$cli ]] &&
      grep -qF '/opt/twig-server-mcp/current' "/usr/local/bin/$cli" ||
      cmp -s "$DEST/deploy/$cli" "/usr/local/bin/$cli" || exit 1
  fi
done
if [[ ! -e /etc/twig-server-mcp/policy.json ]]; then
  if [[ -n ${TWIG_POLICY_SOURCE:-} ]]; then install -o root -g twig-mcp -m 640 "$TWIG_POLICY_SOURCE" /etc/twig-server-mcp/policy.json
  else install -o root -g twig-mcp -m 640 "$DEST/policy.json" /etc/twig-server-mcp/policy.json; fi
fi
if [[ ! -e /etc/twig-server-mcp/settings.json ]]; then
  printf '{"logLevel":"info"}\n' >/etc/twig-server-mcp/settings.json
fi
chown root:twig-mcp /etc/twig-server-mcp/settings.json
chmod 640 /etc/twig-server-mcp/settings.json
random_key() { [[ -s $1 ]] || (umask 027; openssl rand -hex 32 >"$1"); chown root:twig-mcp "$1"; chmod 640 "$1"; }
random_key /etc/twig-server-mcp/read.key
cat >/etc/systemd/system/twig-server-snapshot.service <<'EOF'
[Unit]
Description=Twig Server MCP allowlisted snapshot
After=local-fs.target
[Service]
Type=oneshot
ExecStart=/usr/bin/node /opt/twig-server-mcp/current/collect.mjs
UMask=0027
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectControlGroups=true
ReadWritePaths=/var/lib/twig-server-mcp/snapshot
RuntimeMaxSec=10
EOF
cat >/etc/systemd/system/twig-server-snapshot.timer <<'EOF'
[Unit]
Description=Refresh Twig Server MCP snapshot
[Timer]
OnBootSec=3s
OnActiveSec=3s
OnUnitActiveSec=15s
AccuracySec=1s
Persistent=false
[Install]
WantedBy=timers.target
EOF
cat >/etc/systemd/system/twig-server-mcp.service <<'EOF'
[Unit]
Description=Twig Server MCP loopback service
After=local-fs.target network.target
Wants=twig-server-snapshot.service
[Service]
Type=simple
User=twig-mcp
Group=twig-mcp
WorkingDirectory=/opt/twig-server-mcp/current
ExecStart=/usr/bin/node /opt/twig-server-mcp/current/server.mjs
Environment=NODE_ENV=production
ReadWritePaths=/var/lib/twig-server-mcp/oauth
UMask=0027
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictNamespaces=true
RestrictRealtime=true
LockPersonality=true
CapabilityBoundingSet=
AmbientCapabilities=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
InaccessiblePaths=-/run/docker.sock -/run/containerd -/run/systemd/private -/run/dbus
MemoryMax=256M
TasksMax=64
[Install]
WantedBy=multi-user.target
EOF
PREV=""
[[ -L /opt/twig-server-mcp/current ]] && PREV=$(readlink /opt/twig-server-mcp/current)
ln -s "$DEST" /opt/twig-server-mcp/current.next
mv -Tf /opt/twig-server-mcp/current.next /opt/twig-server-mcp/current
[[ -n $PREV ]] && ln -sfn "$PREV" /opt/twig-server-mcp/previous
for cli in twig-login twig-stop; do
  install -o root -g root -m 700 "$DEST/deploy/$cli" "/usr/local/bin/$cli"
done
systemctl daemon-reload
systemctl enable twig-server-snapshot.timer twig-server-mcp.service >/dev/null
systemctl restart twig-server-snapshot.timer
systemctl start twig-server-snapshot.service
systemctl restart twig-server-mcp.service
printf 'Installed release %s\n' "$RELEASE"
