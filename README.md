## Development Setup

Follow the steps below to set up the development environment.

1. Rename `backend/example.env` to `backend/.env`, then edit the values in `backend/.env` as needed.
2. Install dependencies:
   - `pnpm install`
3. Start required services:
   - `docker compose -f compose.dev.yaml up -d`
4. One-time database/ORM setup:
   - `cd main`
   - `pnpm run push`
   - `pnpm run seed`
5. Start the backend (Rust):
   - `cd backend`
   - `cargo run`
6. Start the frontend (Next.js):
   - `cd main`
   - `pnpm run dev`

Notes:
- Steps `1` through `4` are for initial setup only.
