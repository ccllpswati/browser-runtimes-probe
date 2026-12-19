#--- 60
sed -i s/https:/http:/ /etc/apk/repositories; apk update 2>&1 | tail -2
#--- 200
apk add nginx curl iproute2 strace lsof less logrotate procps 2>&1 | tail -3
#--- 60
mkdir -p /run/nginx /var/www/html; echo hello > /var/www/html/index.html; printf 'server {\n  listen 80;\n  root /var/www/html;\n}\n' > /etc/nginx/http.d/default.conf; nginx -t && nginx; sleep 0.3; chmod 000 /var/www/html/index.html; curl -s -o /dev/null -w '%{http_code}\n' localhost; tail -1 /var/log/nginx/error.log
