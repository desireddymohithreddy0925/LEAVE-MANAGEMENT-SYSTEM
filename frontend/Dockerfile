# ==============================================================================
# Stage 1: Typecheck, Verify & Build Production Vite SPA
# ==============================================================================
FROM node:20-alpine AS builder

WORKDIR /app

# Install deterministic production & build dependencies first for layer caching
COPY package*.json ./
RUN npm ci

# Copy frontend source (.dockerignore prevents local .env files from leaking in)
COPY . .

# Default to "/" (same-origin Nginx proxy -> /api/*) unless overridden cleanly
ARG VITE_API_BASE_URL=/
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN npm run typecheck \
    && npm run build \
    && EXPECT_SAME_ORIGIN_API=true npm run verify:build

# ==============================================================================
# Stage 2: Unprivileged Nginx Runtime Serving Static Assets + API Proxy
# ==============================================================================
FROM nginx/nginx-unprivileged:1.30-alpine3.24 AS runner

LABEL maintainer="Leave Management System Team" \
      version="1.0.0" \
      description="Production Nginx SPA container for Leave Management System Frontend"

COPY security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder --chown=nginx:nginx /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
