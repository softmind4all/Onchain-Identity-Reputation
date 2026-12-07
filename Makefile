SHELL := /bin/bash
.DEFAULT_GOAL := help

.PHONY: help install verify contracts sdk backend app evidence admin clean

help: ## Show targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-10s %s\n", $$1, $$2}'

install: ## Install JS dependencies in all three packages
	cd sdk && npm ci
	cd backend && npm ci
	cd app && npm ci

verify: contracts sdk backend app ## Run every local suite exactly as CI does

contracts: ## Format, lint, test and build the Soroban contracts
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings
	cargo test --workspace
	cargo build --workspace --target wasm32v1-none --release

sdk: ## Build, lint and test the SDK with coverage thresholds
	cd sdk && npm run build && npm run lint && npm run test:coverage

backend: ## Test the oracle backend with coverage thresholds
	cd backend && npm run test:coverage

app: ## Test and production-build the frontend
	cd app && npm run test:coverage
	cd app && NEXT_PUBLIC_RPC_URL=https://soroban-testnet.stellar.org \
		NEXT_PUBLIC_NETWORK_PASSPHRASE="Test SDF Network ; September 2015" \
		npm run build

evidence: ## Re-verify the public Testnet deployment evidence (read-only)
	./scripts/verify-testnet-evidence.sh

admin: ## Print the live Testnet admin posture (read-only)
	./scripts/check-admin-posture.sh

clean: ## Remove build output
	cargo clean
	rm -rf sdk/dist sdk/coverage backend/coverage app/coverage app/.next
