# syntax=docker/dockerfile:1
FROM node:26-bookworm-slim AS builder

RUN npm install --global pnpm@10.32.1

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY main/package.json ./main/package.json
RUN --mount=type=cache,id=secrethome-pnpm-main,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store

COPY main ./main

ARG NEXT_PUBLIC_FILES_URL=/files
ENV NEXT_PUBLIC_FILES_URL=$NEXT_PUBLIC_FILES_URL
ARG NEXT_PUBLIC_FILE_API_URL=/file-api
ENV NEXT_PUBLIC_FILE_API_URL=$NEXT_PUBLIC_FILE_API_URL

RUN pnpm --filter main build

FROM node:26-bookworm-slim AS runner

ENV NODE_ENV=production

RUN npm install --global pnpm@10.32.1

WORKDIR /app

COPY --from=builder --chown=node:node /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/main ./main

WORKDIR /app/main
USER node

EXPOSE 3000

CMD ["pnpm", "start", "--hostname", "0.0.0.0", "--port", "3000"]
