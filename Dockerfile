FROM node:22-alpine

WORKDIR /app

# Create non-root runtime user (UID/GID 1000 for NAS filesystem alignment)
RUN deluser --remove-home node 2>/dev/null || true \
    && addgroup -g 1000 appgroup \
    && adduser -D -u 1000 -G appgroup appuser \
    && mkdir -p /data/exports \
    && chown -R appuser:appgroup /app /data

COPY --chown=appuser:appgroup web/ ./web/
COPY --chown=appuser:appgroup server/ ./server/

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8000 \
    ENGRAVING_DATA_DIR=/data

USER appuser

VOLUME ["/data"]
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8000/api/health || exit 1

CMD ["node", "server/server.mjs"]
