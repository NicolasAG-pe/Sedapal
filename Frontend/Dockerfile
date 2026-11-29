FROM nginx:stable-alpine

COPY Frontend/index.html /var/www/html/index.html
COPY Frontend/hm-api-config.js /var/www/html/hm-api-config.js
COPY Frontend/assets/ /var/www/html/assets/
COPY Shared/api.js Shared/ui.js Shared/styles.css Shared/icons.js Shared/two-factor-ui.js Shared/password-recovery-ui.js Shared/incident-timeline.js /var/www/html/shared/
COPY Shared/assets/ /var/www/html/shared/assets/

COPY Frontend/nginx/default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
