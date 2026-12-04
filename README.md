# Rentomatic Tenant Portal

Tenants sign in at `/login` to view their tenancy at `/tenant`. The workspace includes rent invoices, utilities, maintenance, the document vault, lease and deposit records, handover media, updates, and household settings.

Invoice links still open `/pay/<token>`. Rent and utility checkouts use the existing UPI and payment proof flows. The Ktor backend handles authorization, proof review, balance updates, and receipt access.

## Environment

- `NEXT_PUBLIC_BACKEND_BASE_URL` points to the Rentomatic Ktor backend.
- `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` configure tenant sign-in. Use the project's publishable or legacy anon key.

In Supabase Auth URL Configuration, allow the exact tenant portal URLs for `/tenant` and `/reset-password` on each deployed tenant hostname. Supabase sends the password recovery email and returns the tenant to `/reset-password`.

## Development

```bash
npm ci
npm test
npm run dev
```

Render builds the portal with `npm ci && npm run build` and starts it with `npm run start -- -p $PORT`.
