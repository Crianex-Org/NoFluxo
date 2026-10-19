# NoFluxo Backend Kubernetes Dockerfile
# Node.js + TypeScript

FROM node:22-alpine AS builder

WORKDIR /app

# Install Node.js dependencies (include dev for tsc)
COPY backend/package*.json ./
# npm ci only: a lockfile out of sync must fail the build. A silent `npm install` fallback once
# resolved @supabase/supabase-js to a release whose realtime client needs a native WebSocket
# (absent in Node 20) and shipped an image that crash-looped at import (2026-10-19).
RUN npm ci --ignore-scripts

# Copy source code
COPY backend/src/ ./src/
COPY backend/tsconfig.json ./

# Build TypeScript
RUN npx tsc

# Production image
FROM node:22-alpine

WORKDIR /app

# Install wget for healthcheck
RUN apk add --no-cache wget

# Create non-root user
RUN adduser -D -u 1001 appuser

# Copy from builder
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY backend/package.json ./

# Create log directory
RUN mkdir -p logs \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 3325

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3325/health || exit 1

CMD ["node", "dist/index.js"]
