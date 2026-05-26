# Sentry Document Vault

A local Vite + React demo for secure document upload, classification, and vault browsing.

## Run Locally

```bash
npm install
npm run dev
```

The app runs at `http://localhost:8080`.

Local demo auth is enabled by default, so the app works without a Supabase project.

Demo credentials:

```text
john@example.com / password123
```

To use Supabase auth instead, copy `.env.example` to `.env` and set:

```text
VITE_AUTH_PROVIDER=supabase
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```

## Useful Scripts

```bash
npm run dev
npm run build
npm run lint
npm run preview
```
