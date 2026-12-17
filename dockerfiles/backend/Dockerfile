FROM rust:1.100-bookworm AS builder

WORKDIR /app

COPY backend/Cargo.toml backend/Cargo.lock ./
COPY backend/.sqlx ./.sqlx
COPY backend/src ./src

ENV SQLX_OFFLINE=true

RUN cargo build --release --locked

FROM debian:bookworm-slim AS runner

RUN apt-get update \
    && apt-get install --no-install-recommends -y ca-certificates curl ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --user-group --create-home secrethome \
    && install -d -o secrethome -g secrethome /data \
    && install -d -m 1777 /data/tmp

WORKDIR /app

COPY --from=builder /app/target/release/backend ./backend

USER secrethome

EXPOSE 20080

CMD ["./backend"]
