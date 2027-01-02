# NoFluxo MCP Agent (Darcy AI) Kubernetes Dockerfile
# FastAPI + Python — production API only (no legacy MCP deps)

FROM python:3.11-slim AS builder

WORKDIR /app

# Install production dependencies
COPY mcp_agent/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --prefix=/install -r requirements.txt

# Copy source code
COPY mcp_agent/ ./src/

# Production image
FROM python:3.11-slim

WORKDIR /app

# Create non-root user
RUN useradd -r -u 1001 appuser

# Copy installed packages from builder
COPY --from=builder /install /usr/local

# Copy the production API source. Precisa ser *.py, e nao apenas
# api_producao.py: o modulo importa vizinhos (tool_call_utils) e copiar um
# arquivo so faz o uvicorn morrer com ModuleNotFoundError na subida.
# O .dockerignore ja mantem .env* e __pycache__ fora do build context.
COPY --from=builder /app/src/*.py ./

RUN chown -R appuser:appuser /app

USER appuser

# Exercise the real startup imports with dummy settings before publishing the image.
RUN --network=none \
    GOOGLE_API_KEY=smoke-test \
    SUPABASE_URL=https://example.invalid \
    SUPABASE_SERVICE_ROLE_KEY=smoke-test \
    ANTHROPIC_API_KEY=smoke-test \
    MCP_AGENT_API_KEY=smoke-test \
    python -B -c 'import api_producao'

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/health')" || exit 1

CMD ["uvicorn", "api_producao:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2"]
