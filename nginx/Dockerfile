FROM node:22-alpine AS frontend
WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM nginx:1.28-alpine
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend /frontend/index.html /frontend/styles.css /frontend/sw.js /frontend/offline.html /usr/share/nginx/html/
COPY --from=frontend /frontend/public/ /usr/share/nginx/html/
COPY --from=frontend /frontend/assets/ /usr/share/nginx/html/assets/
COPY --from=frontend /frontend/build/ /usr/share/nginx/html/build/
