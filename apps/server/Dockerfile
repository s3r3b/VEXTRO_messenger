FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/server/package.json apps/server/
COPY packages/crypto/package.json packages/crypto/
RUN pnpm install --frozen-lockfile --filter @vextro/server...
COPY apps/server apps/server
COPY packages/crypto packages/crypto
RUN pnpm --filter @vextro/server build

FROM node:24-alpine
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY packages/crypto/package.json packages/crypto/
RUN pnpm install --frozen-lockfile --prod --filter @vextro/server...
COPY --from=build /repo/apps/server/dist apps/server/dist
COPY packages/crypto packages/crypto
WORKDIR /repo/apps/server
EXPOSE 3001
CMD ["node", "dist/server.js"]
