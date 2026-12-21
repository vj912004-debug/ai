# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Build-time public settings (never put secrets here: they end up in the browser bundle).
ARG VITE_API_BASE_URL=""
ARG VITE_SUPABASE_URL=""
ARG VITE_SUPABASE_ANON_KEY=""
ARG VITE_EMBED_ALLOWED_ORIGINS=""
ARG VITE_APP_NAME="ERP Personal AI"
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY \
    VITE_EMBED_ALLOWED_ORIGINS=$VITE_EMBED_ALLOWED_ORIGINS \
    VITE_APP_NAME=$VITE_APP_NAME
RUN npx vite build

FROM nginx:1.27-alpine
ENV BACKEND_URL=http://backend:3000 \
    MAX_UPLOAD_MB=25 \
    FRAME_ANCESTORS=""
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1
