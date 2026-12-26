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

FROM debian:trixie-slim AS ffmpeg-builder

ARG FFMPEG_VERSION=9.1
WORKDIR /build

RUN apt-get update \
    && apt-get install --no-install-recommends -y build-essential ca-certificates curl gpg gpgv \
        libdav1d-dev libopus-dev libvpx-dev libx264-dev nasm pkg-config xz-utils zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*

RUN curl --fail --silent --show-error --location --output ffmpeg.tar.xz \
        "https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz" \
    && curl --fail --silent --show-error --location --output ffmpeg.tar.xz.asc \
        "https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz.asc" \
    && curl --fail --silent --show-error --location --output ffmpeg-devel.asc \
        "https://ffmpeg.org/ffmpeg-devel.asc" \
    && gpg --batch --dearmor --output ffmpeg-release.gpg ffmpeg-devel.asc \
    && gpgv --status-fd 1 --keyring /build/ffmpeg-release.gpg ffmpeg.tar.xz.asc ffmpeg.tar.xz > ffmpeg-signature.status \
    && grep -Fq '[GNUPG:] VALIDSIG FCF986EA15E6E293A5644F10B4322F04D67658D8 ' ffmpeg-signature.status \
    && tar -xf ffmpeg.tar.xz --strip-components=1

RUN ./configure --prefix=/out --disable-autodetect --disable-doc --disable-ffplay \
        --enable-gpl --enable-libdav1d --enable-libopus --enable-libvpx --enable-libx264 --enable-zlib \
    && make -j4 ffmpeg ffprobe \
    && install -D -s ffmpeg /out/bin/ffmpeg \
    && install -D -s ffprobe /out/bin/ffprobe

FROM debian:trixie-slim AS runner

RUN apt-get update \
    && apt-get install --no-install-recommends -y ca-certificates curl libdav1d7 libopus0 libvpx9 libx264-164 zlib1g \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --user-group --create-home secrethome \
    && install -d -o secrethome -g secrethome /data \
    && install -d -m 1777 /data/tmp

WORKDIR /app

COPY --from=builder /out/backend ./backend
COPY --from=ffmpeg-builder /out/bin/ffmpeg /out/bin/ffprobe /usr/local/bin/

USER secrethome

EXPOSE 20080

CMD ["./backend"]
