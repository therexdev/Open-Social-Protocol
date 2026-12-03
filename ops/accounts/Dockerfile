FROM node:22-bookworm-slim
WORKDIR /app

# Keep this service's dependencies independent of the protocol build.
COPY apps/accounts/package.json apps/accounts/package-lock.json ./apps/accounts/
RUN npm ci --prefix apps/accounts --workspaces=false --omit=dev --no-audit --no-fund
COPY apps/accounts/src ./apps/accounts/src
RUN mkdir -p /app/data && chown node:node /app/data

USER node
ENV NODE_ENV=production \
    OSP_ACCOUNTS_HOST=0.0.0.0 \
    OSP_ACCOUNTS_PORT=8791 \
    OSP_ACCOUNTS_DATA_DIR=/app/data
EXPOSE 8791
CMD ["node", "apps/accounts/src/main.mjs"]
