PKGSITE_BIN := $(shell go env GOPATH)/bin/pkgsite
GOLANGCI_LINT_BIN := $(shell go env GOPATH)/bin/golangci-lint
DLV_BIN := $(shell go env GOPATH)/bin/dlv
DEBUG_PORT := 2345

# Standalone CLI game in a container (deploy/cli). --project-directory . in the
# docker-* targets resolves its build context, ./data mount, and .env against the
# repo root. The browser version's image is deploy/web/Dockerfile (docker-web,
# and the Fly.io deploy below).
CLI_COMPOSE := deploy/cli/docker-compose.yml

## ── Run ──────────────────────────────────────────────────────────────────────

.PHONY: cli
cli:                   ## Play in the terminal: type commands at a text prompt (requires Go)
	go run ./cmd/cli

.PHONY: web
web:                   ## Play in the browser: open http://localhost:8090 for the 3D map (requires Go; ONTO_WEB_ADDR changes the address)
	go run ./cmd/web

.PHONY: debug
debug:                 ## Start a headless Delve debug server on :2345 for VS Code (or any IDE) to attach to
	@if [ ! -f "$(DLV_BIN)" ]; then \
		echo "Installing delve..."; \
		go install github.com/go-delve/delve/cmd/dlv@latest; \
	fi
	@echo "Delve listening on :$(DEBUG_PORT) — attach your IDE debugger now (VS Code: 'Attach to Onto (Delve)')"
	$(DLV_BIN) debug ./cmd/cli --headless --listen=:$(DEBUG_PORT) --api-version=2 --accept-multiclient

.PHONY: debug-kill
debug-kill:            ## Force-kill any stuck dlv/debug processes (use if a debug session hangs, e.g. paused at a breakpoint after the client disconnects)
	@pids=$$(pgrep -f 'dlv debug|dlv exec|__debug_bin|debugserver.*__debug_bin' 2>/dev/null); \
	if [ -z "$$pids" ]; then \
		echo "No stuck debug processes found."; \
	else \
		echo "Killing: $$pids"; \
		kill -9 $$pids; \
	fi

.PHONY: docker-run
docker-run: docker-build  ## Build (if needed) and run the CLI game in Docker
	docker compose -f $(CLI_COMPOSE) --project-directory . run --rm cli

## ── Build ────────────────────────────────────────────────────────────────────

.PHONY: build
build:                 ## Build the native binary to ./onto
	go build -o onto ./cmd/cli

.PHONY: build-web
build-web:             ## Build the native web binary to ./onto-web (embeds static assets)
	go build -o onto-web ./cmd/web

.PHONY: docker-build
docker-build:          ## Build the CLI game Docker image
	docker compose -f $(CLI_COMPOSE) --project-directory . build

.PHONY: docker-clean
docker-clean:          ## Stop and remove any leftover CLI containers, anonymous volumes, and networks
	docker compose -f $(CLI_COMPOSE) --project-directory . down --volumes --remove-orphans

## ── Deploy (Fly.io) ──────────────────────────────────────────────────────────
# fly.toml (repo root) describes the deployment; these wrap the flyctl commands.
# Requires flyctl (https://fly.io/docs/flyctl/install/) and `fly auth login`.

FLY_APP    := $(shell sed -n 's/^app = "\(.*\)"/\1/p' fly.toml)
FLY_REGION := $(shell sed -n 's/^primary_region = "\(.*\)"/\1/p' fly.toml)

.PHONY: fly-setup
fly-setup:             ## One-time: create the Fly.io app named in fly.toml and its 1 GB data volume
	fly apps create $(FLY_APP)
	fly volumes create onto_data --app $(FLY_APP) --region $(FLY_REGION) --size 1 --yes

.PHONY: deploy
deploy:                ## Build and deploy the browser version to Fly.io (https://<app>.fly.dev)
	fly deploy --ha=false

.PHONY: fly-logs
fly-logs:              ## Tail the deployed app's logs
	fly logs --app $(FLY_APP)

.PHONY: docker-web
docker-web:            ## Build and run the deployable web image locally on :8090 (saves to a Docker volume)
	docker build -f deploy/web/Dockerfile -t onto-web .
	docker run --rm -p 8090:8090 -v onto-web-data:/data onto-web

## ── Test ─────────────────────────────────────────────────────────────────────

.PHONY: test
test: test-js          ## Run all tests (Go + front-end JS)
	go test ./...

.PHONY: test-js
test-js:               ## Run the front-end JS unit tests (requires Node.js)
	cd internal/interface/web && node --test

# The game as a native library for the desktop client (clients/godot):
# libonto.dylib on macOS, libonto.so on Linux, libonto.dll on Windows, with
# libonto.h beside it, in bin/. Needs a C compiler (cgo).
LIBONTO_EXT := $(if $(filter darwin,$(shell go env GOOS)),dylib,$(if $(filter windows,$(shell go env GOOS)),dll,so))

.PHONY: libonto
libonto:               ## Build the game as a native library for the desktop client (needs a C compiler)
	CGO_ENABLED=1 go build -buildmode=c-shared -o bin/libonto.$(LIBONTO_EXT) ./cmd/libonto

.PHONY: libonto-test
libonto-test: libonto  ## Build libonto and play it from a small C program
	$(CC) -o bin/libonto-smoke cmd/libonto/testdata/smoke.c -Ibin -Lbin -lonto -Wl,-rpath,$(CURDIR)/bin
	ONTO_UNLOCK_ALL=1 bin/libonto-smoke

# The desktop client (clients/godot, Godot 4.7 .NET) links the game in from
# its own bin/; open that folder in the Godot editor after this.
.PHONY: godot
godot: libonto          ## Build libonto into the desktop client (clients/godot/bin) to open it in Godot
	mkdir -p clients/godot/bin
	cp bin/libonto.$(LIBONTO_EXT) clients/godot/bin/

.PHONY: godot-test
godot-test: libonto     ## Build the desktop client's C# and test its binding to libonto (requires the .NET 8 SDK)
	cd clients/godot && dotnet build
	cd clients/godot/tests && ONTO_LIB_DIR=$(CURDIR)/bin dotnet test

.PHONY: lint-js
lint-js:               ## Lint and type-check the front-end JS (requires Node.js)
	cd internal/interface/web && npm ci && npm run lint

.PHONY: test-e2e
test-e2e:              ## Run the browser smoke test: starts the web server and plays moves in headless Chromium (requires Node.js and Go)
	cd internal/interface/web/e2e && npm ci && npx playwright install chromium && npx playwright test

.PHONY: validate-locations
.PHONY: textures
textures:              ## Re-bake the 3D view's surface textures from Poly Haven (requires Python 3, Pillow and network access)
	python3 scripts/textures.py

validate-locations:    ## Validate data/locations.json graph invariants
	go run ./scripts/validate_locations.go

.PHONY: lint
lint:                  ## Run golangci-lint v2 (requires: go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@latest)
	$(GOLANGCI_LINT_BIN) run ./...

.PHONY: fmt
fmt:                   ## Format all Go source files with gofmt
	gofmt -w .
	$(GOLANGCI_LINT_BIN) run --fix ./...

.PHONY: mocks
mocks:                 ## Regenerate testify mocks from domain interfaces (requires: go install github.com/vektra/mockery/v2@latest)
	mockery

## ── Misc ─────────────────────────────────────────────────────────────────────

.PHONY: toc
toc:                   ## Regenerate the README table of contents
	docker run --rm -v $(PWD):/work -w /work node:18 npx -y markdown-toc -i README.md

.PHONY: help
help:                  ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*##' Makefile | awk 'BEGIN {FS = ":.*##"}; {printf "  %-16s %s\n", $$1, $$2}'

.PHONY: docs
docs:                  ## Start local documentation server (installs pkgsite if needed)
	@echo "Starting documentation server on http://localhost:6060..."
	@if [ ! -f "$(PKGSITE_BIN)" ]; then \
		echo "Installing pkgsite..."; \
		go install golang.org/x/pkgsite/cmd/pkgsite@v0.1.0; \
	fi
	@echo "Press Ctrl+C to stop"
	@$(PKGSITE_BIN) -http=:6060