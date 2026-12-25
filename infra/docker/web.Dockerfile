FROM node:22.12-alpine AS build

WORKDIR /app
COPY frontend/web/package.json frontend/web/package-lock.json ./
RUN npm ci

COPY frontend/web/tsconfig.json frontend/web/tsconfig.app.json frontend/web/vite.config.ts frontend/web/index.html ./
COPY frontend/web/src ./src

# Optional build-time overrides. Leave empty to use same-origin /api and /ws
# behind the bundled nginx reverse proxy.
ARG VITE_API_BASE=
ARG VITE_WS_BASE=
ENV VITE_API_BASE=${VITE_API_BASE}
ENV VITE_WS_BASE=${VITE_WS_BASE}

RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime

COPY infra/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
