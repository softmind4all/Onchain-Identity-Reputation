# Oracle API image.
#
# Build from the repository root so the local `sdk` package (a `file:../sdk`
# dependency) is inside the build context:
#
#   docker build -f backend/Dockerfile -t onchain-identity-oracle .
#   docker run -p 3001:3001 --env-file .env onchain-identity-oracle
#
# The image runs as the non-root `node` user and exposes GET /health.

FROM node:24-bookworm-slim AS sdk
WORKDIR /app/sdk
COPY sdk/package.json sdk/package-lock.json ./
RUN npm ci
COPY sdk/ ./
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app

# Runtime SDK: built dist plus its production dependencies.
COPY sdk/package.json sdk/package-lock.json ./sdk/
COPY --from=sdk /app/sdk/dist ./sdk/dist
RUN cd sdk && npm ci --omit=dev

COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci --omit=dev

COPY backend/ ./backend/

WORKDIR /app/backend
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

USER node
CMD ["node", "src/index.js"]
