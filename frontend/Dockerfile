FROM node:24-alpine AS build

ENV PNPM_HOME=/pnpm
ENV PATH=${PNPM_HOME}:${PATH}

RUN corepack enable

WORKDIR /workspace/frontend

COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY frontend ./
ARG VITE_RECOVERY_READ_ONLY=false
ENV VITE_RECOVERY_READ_ONLY=${VITE_RECOVERY_READ_ONLY}
ARG VITE_PRODUCT_ANALYTICS_SOURCE
ENV VITE_PRODUCT_ANALYTICS_SOURCE=${VITE_PRODUCT_ANALYTICS_SOURCE}
ARG VITE_PRODUCTION_ENABLED=false
ARG VITE_PRODUCTION_CATALOG_ENABLED=false
ARG VITE_MANUAL_TABLES_ENABLED=false
ENV VITE_PRODUCTION_ENABLED=${VITE_PRODUCTION_ENABLED} \
    VITE_PRODUCTION_CATALOG_ENABLED=${VITE_PRODUCTION_CATALOG_ENABLED} \
    VITE_MANUAL_TABLES_ENABLED=${VITE_MANUAL_TABLES_ENABLED}
RUN pnpm build

FROM nginxinc/nginx-unprivileged:1.29.8-alpine

COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/frontend/dist /usr/share/nginx/html

USER nginx
