# syntax=docker/dockerfile:1
FROM rust:1.100-bookworm AS builder

ARG TARGETPLATFORM
WORKDIR /app

COPY backend/Cargo.toml backend/Cargo.lock backend/build.rs ./
COPY backend/migrations ./migrations
COPY backend/.sqlx ./.sqlx
COPY backend/src ./src

ENV SQLX_OFFLINE=true

# Rebuild the app when this layer changes, even if source timestamps predate the cache.
RUN --mount=type=cache,id=secrethome-cargo-registry,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,id=secrethome-cargo-target-${TARGETPLATFORM},target=/app/target,sharing=locked \
    cargo clean --release --locked -p backend \
    && cargo build --release --locked \
    && install -D target/release/backend /out/backend

FROM debian:bookworm-slim AS runner

RUN apt-get update \
    && apt-get install --no-install-recommends -y ca-certificates curl ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --user-group --create-home secrethome \
    && install -d -o secrethome -g secrethome /data \
    && install -d -m 1777 /data/tmp

WORKDIR /app

COPY --from=builder /out/backend ./backend

USER secrethome

EXPOSE 20080

CMD ["./backend"]
