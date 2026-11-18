FROM registry.kubernetes.crianex.com/nofluxo-studies-api@sha256:6d1c053bebd94a0e24475061ce393db11cdc0aae64532e999e5de5591b0c8066
COPY --chown=appuser:appuser learner.js /app/dist/services/studies/learner.js
ARG GIT_COMMIT=unknown
ENV GIT_COMMIT=$GIT_COMMIT
