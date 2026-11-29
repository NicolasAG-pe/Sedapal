FROM nginx:stable-alpine

COPY Frontend/index.html /var/www/html/index.html
COPY Frontend/hm-api-config.js /var/www/html/hm-api-config.js
COPY Frontend/assets/ /var/www/html/assets/
COPY Shared/api.js Shared/ui.js Shared/styles.css Shared/icons.js Shared/two-factor-ui.js Shared/password-recovery-ui.js Shared/incident-timeline.js /var/www/html/shared/
COPY Shared/assets/ /var/www/html/shared/assets/

COPY Frontend/nginx/default.conf /etc/nginx/conf.d/default.conf

# Nginx sin privilegios: sin directiva user, PID en /tmp y caché propiedad de nginx.
# El puerto 80 se mantiene: Docker y containerd 2 permiten puertos bajos sin root en el contenedor.
RUN sed -i -e '/^user /d' -e 's#^pid .*#pid /tmp/nginx.pid;#' /etc/nginx/nginx.conf \
    && chown -R nginx:nginx /var/cache/nginx
USER nginx

EXPOSE 80
