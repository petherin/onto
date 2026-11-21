# Image for the Onto web server (cmd/web): one Go binary that embeds the
# browser Reality Map and serves the JSON API, so a single container is the
# whole app. fly.toml (repo root) builds and deploys it on Fly.io; it also runs
# anywhere else that runs a container:
#
#   docker build -f deploy/web/Dockerfile -t onto-web .
#   docker run --rm -p 8090:8090 -v onto-data:/data onto-web
#
# Build context is the repository root.

# ── Build stage ──────────────────────────────────────────────────────────────
# Base images are pinned by digest (the tag is kept for readability) so a
# re-pushed tag can't change what's built; Dependabot proposes updates.
FROM golang:1.27-alpine@sha256:70bd7ddea8b6cbe5d6943cde279d6b67feb10cc924fb9100d1d8757c1575b280 AS builder

WORKDIR /build

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o onto-web ./cmd/web

# ── Runtime stage ─────────────────────────────────────────────────────────────
FROM alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf

# An unprivileged user to run the server as. The entrypoint starts as root only
# to make the data volume writable (a freshly created Fly volume is root-owned).
RUN addgroup -S onto && adduser -S -G onto onto \
 && mkdir -p /data && chown onto:onto /data

WORKDIR /app
COPY --from=builder /build/onto-web .

# The saved universe lives on the mounted volume, so explored realities survive
# restarts and redeploys. With no file there yet, the server starts from the
# built-in seed map and writes the file on its first save.
ENV ONTO_WEB_ADDR=:8090 \
    ONTO_DATA_FILE=/data/locations.json
EXPOSE 8090
VOLUME /data

# Make /data writable by the app user, then run the server as that user (not
# root) with BusyBox su, which keeps the environment (ONTO_*) and replaces
# itself rather than forking, so the server ends up as PID 1 and receives the
# stop signal directly and can save before exiting.
ENTRYPOINT ["/bin/sh", "-c", "chown -R onto:onto /data && exec su -s /bin/sh onto -c 'exec ./onto-web'"]
