# BuildSafe

BuildSafe is a modular construction safety and compliance monitoring foundation targeting Nairobi County, Kenya. Milestone 1 provides authentication, user and role management, audit logging, dashboards and system documentation. It does not provide live NCA or Nairobi County integrations.

## Stack

- React, TypeScript, Vite, React Router, TanStack Query
- Fastify, TypeScript, Prisma and PostgreSQL/PostGIS
- Argon2id, HTTP-only sessions, CORS and CSRF origin/header checks
- Vitest and React Testing Library

## Structure

```text
apps/frontend
apps/backend
docs
docker-compose.yml
```

## Prerequisites

- Node.js 20 or newer
- npm 10 or newer
- PostgreSQL with PostGIS, either through Docker or an approved hosted database such as Supabase

## Setup

```powershell
npm install
copy .env.example .env
copy .env apps\backend\.env
npm run prisma:generate -w apps/backend
npm run db:migrate
npm run db:seed
npm run dev
```

For a local Docker database, run `docker compose up -d postgres` before the Prisma commands.

Frontend: `http://localhost:5173`  
Backend: `http://localhost:4000`  
API documentation: `http://localhost:4000/docs`

### Use hosted PostgreSQL instead of Docker

Create a development database with PostGIS enabled. Put its connection URI in `DATABASE_URL` in both `.env` files, then skip `docker compose up -d postgres` and run the Prisma migration, seed and development commands above. Keep database credentials out of source control; `.env` files are ignored by Git.

## Administrator bootstrap

Set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` in `apps\backend\.env`, then run `npm run db:bootstrap`. Credentials are never hardcoded. Do not use weak bootstrap passwords.

## Database commands

```powershell
npm run db:migrate
npm run db:seed
npm run prisma:generate -w apps/backend
```

## Validation

```powershell
npm run typecheck
npm run build
npm run test
npm run lint
```

## Milestone status

Implemented: foundation, database schema, authentication, sessions, password reset, RBAC/permissions, user administration and audit logging.  
Planned: project registration, document uploads, approval verification, inspections, public reporting and compliance analytics.
