#--- 20
for c in systemctl nginx curl ss strace lsof vi less journalctl unshare nsenter; do printf '%s=%s ' $c "$(command -v $c)"; done; echo; mount | grep cgroup; cat /etc/apt/preferences.d/* /etc/apt/sources.list /etc/apt/sources.list.d/* 2>/dev/null
#--- 300
sed -i s/https:/http:/ /etc/apt/sources.list /etc/apt/sources.list.d/* 2>/dev/null; apt-get -o Acquire::Languages=none update 2>&1 | tail -5
#--- 500
export DEBIAN_FRONTEND=noninteractive; apt-get install -y --no-install-recommends systemd dbus nginx-light curl iproute2 strace lsof vim-tiny less procps logrotate 2>&1 | tail -25
#--- 20
ls -l /lib/systemd/systemd /sbin/init; systemctl --version | head -1; nginx -v; df -h / | tail -1; free -m | head -2
#--- 120
# No IPv6 in this kernel, so nginx's default site can't start.
export DEBIAN_FRONTEND=noninteractive; nginx -t 2>&1 | tail -3; sed -i '/\[::\]/d' /etc/nginx/sites-available/default; dpkg --configure -a 2>&1 | tail -5; apt-get clean; rm -rf /var/lib/apt/lists/*; nginx -t 2>&1 | tail -2
#--- 30
sync; echo 3 > /proc/sys/vm/drop_caches; free -m | head -2; dpkg -l nginx-light systemd | tail -2
