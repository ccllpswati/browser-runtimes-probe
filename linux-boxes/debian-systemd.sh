#--- 60
# systemd as process 1 of its own namespaces, since the image's own init has to stay process 1 of the machine.
printf '#!/bin/sh\nexec env -i container=unkernel PATH=/usr/sbin:/usr/bin:/sbin:/bin /lib/systemd/systemd --system\n' > /usr/local/sbin/boot-systemd
printf '#!/bin/sh\nexec nsenter -t "$(pgrep -xo systemd)" -p -m "$@"\n' > /usr/local/sbin/in-systemd
chmod +x /usr/local/sbin/boot-systemd /usr/local/sbin/in-systemd
# This kernel has neither. With the first, each df hangs for a second in a wait that stops the machine being saved.
systemctl mask proc-sys-fs-binfmt_misc.automount systemd-modules-load.service 2>&1 | tail -2
pkill nginx; systemctl enable nginx 2>&1 | tail -1
setsid unshare --fork --pid --mount --mount-proc /usr/local/sbin/boot-systemd </dev/null >/var/log/boot-systemd.log 2>&1 &
until pgrep -x systemd >/dev/null; do sleep 0.1; done
#--- 120
until in-systemd systemctl is-system-running 2>/dev/null | grep -qE 'starting|running|degraded'; do sleep 0.2; done
time in-systemd systemctl is-system-running --wait; in-systemd systemctl --no-pager --failed
#--- 60
in-systemd systemctl --no-pager status nginx | head -12; curl -s -o /dev/null -w '%{http_code}\n' localhost
#--- 60
in-systemd systemctl restart nginx && in-systemd systemctl is-active nginx; in-systemd journalctl --no-pager -u nginx -n 6; in-systemd ps ax | head -12; in-systemd hostnamectl 2>&1 | head -4
#--- 30
sync; echo 3 > /proc/sys/vm/drop_caches; free -m | head -2
