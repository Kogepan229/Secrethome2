# syntax=docker/dockerfile:1
FROM node:26
WORKDIR /secrethome

RUN apt-get update && \
  apt-get install --no-install-recommends -y curl && \
  rm -rf /var/lib/apt/lists/*

COPY ./package.json ./pnpm-lock.yaml ./pnpm-workspace.yaml ./
COPY ./main/package.json ./main/

RUN --mount=type=cache,id=secrethome-pnpm-dev,target=/root/.local/share/pnpm/store,sharing=locked \
    npm install --global "$(node -p 'require("./package.json").packageManager')" \
    && pnpm install
