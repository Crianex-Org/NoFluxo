# NoFluxo Frontend (SvelteKit) Kubernetes Dockerfile
# adapter-static build → nginx serves pre-built HTML/CSS/JS

# ── Builder ────────────────────────────────────────────────────────────────
FROM node:20-bullseye AS builder

# Enable pnpm via corepack
RUN corepack enable && corepack prepare pnpm@10.12.1 --activate

WORKDIR /app

# Copy package files and postinstall script, then install dependencies
COPY frontend/package.json frontend/pnpm-lock.yaml ./
COPY frontend/scripts/ ./scripts/
RUN pnpm install --frozen-lockfile

# Copy source code (adapter-static is already in svelte.config.js)
COPY frontend/ ./
# MathJax for the studies reader: prebuild (scripts/copy-study-math.cjs) reads it from
# <repo>/nofluxo_estudos, which is /nofluxo_estudos here since the app lives in /app.
COPY nofluxo_estudos/assets/mathjax/ /nofluxo_estudos/assets/mathjax/

# Build-time environment variables (baked into the bundle via $env/static/public)
ARG PUBLIC_SUPABASE_URL
ARG PUBLIC_SUPABASE_ANON_KEY
ARG PUBLIC_API_URL=https://api-nofluxo.crianex.com
ARG PUBLIC_STUDIES_API_URL=https://no-fluxo-api-estudos.crianex.com
ARG PUBLIC_REDIRECT_URL=https://no-fluxo.crianex.com
ARG PUBLIC_ENVIRONMENT=production
# Commit publicado: vai para /health.json para o workflow confirmar o rollout
ARG GIT_SHA=

# Build the SvelteKit app (outputs to ./build as static files)
# O adapter já gerou health.json.gz/.br com o conteúdo antigo e o nginx
# (gzip_static) os entrega a quem aceita gzip: apagar para todos verem o commit.
RUN pnpm build \
    && printf '{"status":"ok","commit":"%s"}\n' "$GIT_SHA" > build/health.json \
    && rm -f build/health.json.gz build/health.json.br

# ── Production (nginx) ────────────────────────────────────────────────────
FROM nginx:1.27-alpine

# Copy static build output to nginx html root
COPY --from=builder /app/build /usr/share/nginx/html

# Add .mjs MIME type (not included in nginx-alpine by default)
RUN sed -i 's|application/javascript\s*js;|application/javascript js mjs;|' /etc/nginx/mime.types

# Headers de segurança (#441). Antes o site não mandava nenhum (a API já manda).
# No nginx, um location com add_header próprio NÃO herda os add_header do
# server: por isso o snippet é incluído no server e em cada location que tem
# add_header. A CSP aqui é mínima (frame-ancestors/object-src/base-uri) e não
# mexe em script-src: o index.html do adapter-static tem script inline.
RUN mkdir -p /etc/nginx/snippets && cat > /etc/nginx/snippets/seguranca.conf <<'NGINX_SEC'
add_header Strict-Transport-Security "max-age=15552000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
add_header Content-Security-Policy "frame-ancestors 'self'; object-src 'none'; base-uri 'self'" always;
NGINX_SEC

# Custom nginx config for SPA routing + pre-compressed files
RUN cat > /etc/nginx/conf.d/default.conf <<'NGINX_CFG'
server {
    listen 3000;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;
    server_tokens off;
    include /etc/nginx/snippets/seguranca.conf;

    # Increase buffer size for large auth headers/cookies (Supabase tokens)
    large_client_header_buffers 4 32k;

    # Serve pre-compressed gzip files (from adapter-static precompress)
    gzip_static on;

    # Cache static assets aggressively (hashed filenames from Vite)
    location /_app/ {
        expires 1y;
        include /etc/nginx/snippets/seguranca.conf;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # Health check endpoint (static/health.json → build/health.json)
    location = /health.json {
        include /etc/nginx/snippets/seguranca.conf;
        add_header Content-Type application/json;
        add_header Cache-Control "no-store";
        try_files /health.json =404;
    }

    # SPA fallback: all routes → index.html (client-side routing)
    location / {
        try_files $uri $uri/ /index.html;
    }
}
NGINX_CFG

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -qO- http://localhost:3000/health.json || exit 1

CMD ["nginx", "-g", "daemon off;"]
