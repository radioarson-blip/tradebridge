# Contributing to TradeBridge

Thank you for your interest in contributing to TradeBridge!

## Development Workflow

1. Fork the repository and clone it locally.
2. Ensure **Node.js >= 20** is installed.
3. Install dependencies and verify the baseline:
   ```bash
   npm install
   npm run build
   npm run build:pages
   npm test
   npm run test:api
   ```
4. Make your changes in `src/`, `data/`, or `scripts/`.
5. Add or update unit tests in `tests/*.test.mjs`.
6. Ensure `npm test`, `npm run test:api`, `npm run build`, and `npm run build:pages` all pass before opening a Pull Request.

## Guidelines

- **No sensitive data**: Never commit real bills of lading, contracts, customer names, real container numbers, credentials, or local machine paths.
- **Keep core deterministic**: All financial and physical calculations in `src/core/` must remain integer-based (`cents`, `grams`, `liters`) with zero floating-point drift.
- **Minimal runtime dependencies**: Prefer standard Node.js / Web platform APIs over heavy frameworks.
