# notes-web: static page + reverse proxy to the API. Unprivileged nginx (runs as non-root on 8080).
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY default.conf.template /etc/nginx/templates/default.conf.template
COPY index.html /usr/share/nginx/html/index.html
ENV API_URL=http://notes-api:8080
EXPOSE 8080
