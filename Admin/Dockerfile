FROM nginx:stable-alpine
COPY Admin/index.html Admin/hm-api-config.js /usr/share/nginx/html/
COPY Admin/assets/ /usr/share/nginx/html/assets/
COPY Shared/ /usr/share/nginx/html/shared/
COPY Frontend/assets/vendor/socket.io.min.js /usr/share/nginx/html/assets/vendor/socket.io.min.js
COPY Admin/nginx/default.conf /etc/nginx/conf.d/default.conf
# Nginx sin privilegios: sin directiva user, PID en /tmp y caché propiedad de nginx.
# El puerto 80 se mantiene: Docker y containerd 2 permiten puertos bajos sin root en el contenedor.
RUN sed -i -e '/^user /d' -e 's#^pid .*#pid /tmp/nginx.pid;#' /etc/nginx/nginx.conf \
    && chown -R nginx:nginx /var/cache/nginx
USER nginx

EXPOSE 80
