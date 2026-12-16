# BuildSafe

BuildSafe-Construction Safety and Compliance Monitoring System initially targeting Nairobi County, Kenya.The platform aims to help prevent unsafe and unapproved construction through project registration, approval verification, construction monitoring, inspections, public reporting and compliance tracking

## Problem statement

> Building collapses in Kenya—especially in and around Nairobi—**remain a recurring safety crisis, driven largely by unapproved construction, weak inspection capacity, and corner-cutting on materials and workmanship**.

Construction safety is a real-world challenge with many causes. Information can be incomplete, records may be difficult to track, and authorities may have limited capacity to review projects and conduct inspections. BuildSafe provides a digital workflow for registering project information, keeping supporting documents organized, and recording administrative review activity.

BuildSafe is intended to support better coordination and accountability.
## How BuildSafe helps

- **A consistent project record:** developers can create drafts with project, site, location, and team details.
- **Organized supporting documents:** PDF, PNG, and JPEG documents are stored privately and kept in version history.
- **A visible review workflow:** authorized officers can find submissions, start an administrative review, record observations, and request additional information.
- **A recorded response loop:** developers can respond to an open request, update the project, and resubmit it for continued review.
- **Accountability and access control:** roles, permissions, ownership checks, project history, and audit events control and record access and activity.

Each diagram below is embedded as a clickable SVG image; select one to open it at full size. Rounded shapes represent people or boundaries, slanted shapes show input/output, rectangles are actions, diamonds are decisions, cylinders are stored data, and labeled arrows indicate the direction of work or data.

### High-level system overview

[![BuildSafe system overview](docs/diagrams/system-overview.svg)](docs/diagrams/system-overview.svg)

### Project registration and review

[![Project registration and administrative review workflow](docs/diagrams/project-review-workflow.svg)](docs/diagrams/project-review-workflow.svg)

This workflow records administrative progress only. It has no permit-approval or structural-safety-certification outcome.

### Project lifecycle

[![Project lifecycle and allowed status transitions](docs/diagrams/project-lifecycle.svg)](docs/diagrams/project-lifecycle.svg)

The current workflow does not represent every statutory approval or inspection step. See [the project workflow guide](docs/13-PROJECT-WORKFLOWS.md) for user-facing details.

## Milestones

Milestones describe the product in increments. Future milestones can be added here as the project grows.

### Milestone 1 — Platform foundation

**Goal:** establish the application, account, permission, and audit foundations.

- React and TypeScript web application with sign-in, registration, dashboards, and profile pages.
- Fastify API backed by Prisma and PostgreSQL.
- Hashed passwords, HTTP-only sessions, password reset flow, and account status.
- Role- and permission-based access control for users and authority roles.
- User administration and audit logging.
- Initial database schema, setup guidance, and technical documentation.

### Milestone 2 — Project registration and administrative review

**Goal:** create a traceable project record and a private developer-to-reviewer workflow.

- Developers can create, edit, submit, and withdraw eligible projects, with site coordinates stored using PostGIS.
- Project team members and project status history are recorded.
- PDF, PNG, and JPEG documents are privately stored, versioned, and downloadable by authorized users.
- Authorized officers can list projects, start an administrative review, record observations, and request information.
- Developers can respond to requests, update project information, and resubmit.
- Backend ownership and permission checks protect project and document routes.

### Future milestones

Inspections, public reporting, live authority integrations, and compliance analytics are not implemented yet. Add each planned or completed increment below as the scope is agreed:

```text
### Milestone N — [Name]
Goal: [What this increment enables]
Status: Planned / In progress / Complete
- [Key user capability]
- [Key technical capability]
```

## Current limitations

- BuildSafe does not connect to live National Construction Authority (NCA) or county systems.
- A project submission, review observation, or status change is not a building permit or statutory approval.
- BuildSafe does not certify structural designs, materials, workmanship, or building safety.
- Inspection scheduling, public reports, and automated compliance decisions are not available.
- Uploaded files are not currently scanned for malware; use trusted source files.

## Technology

- **Frontend:** React, TypeScript, Vite, React Router, TanStack Query, React Hook Form, and Zod.
- **Backend:** Fastify, TypeScript, Prisma, and PostgreSQL/PostGIS.
- **Security:** Argon2id password hashing, HTTP-only sessions, role-based permissions, CORS, and CSRF checks.
- **Tests and tooling:** Vitest, React Testing Library, and Oxlint.

## Repository structure

```text
apps/
  frontend/                 React application and user workspaces
    src/App.tsx             Application shell, navigation, and routes
    src/ProjectPages.tsx    Developer and authority project workflows
    src/services/api.ts     Typed browser-to-API requests
  backend/                  Fastify API
    prisma/schema.prisma    Database models and relations
    prisma/migrations/      Versioned database changes
    prisma/seed.ts          Roles, permissions, and bootstrap setup
    src/modules/projects/   Project rules, routes, and private storage
docs/                       Architecture, database, API, and workflow guides
  diagrams/                 SVG images embedded in this README
.env.example                Public template containing placeholders only
docker-compose.yml          Optional local PostgreSQL/PostGIS service
```

## Run locally

### Prerequisites

- Node.js 22.22.2 or newer (or Node.js 24.15.0 or newer).
- npm 10 or newer.
- PostgreSQL with PostGIS, locally or through an approved hosted development database.

### Configure and start

From the repository root in PowerShell:

```powershell
npm install
Copy-Item .env.example .env
Copy-Item .env apps\backend\.env
```

Set `DATABASE_URL` in both `.env` files to your development database connection string. Then run:

```powershell
npm run prisma:generate -w apps/backend
npm run db:migrate
npm run db:seed
npm run dev
```

For a local Docker database, start PostgreSQL/PostGIS before migrations:

```powershell
docker compose up -d postgres
```

To use hosted PostgreSQL instead, enable PostGIS on a **development** database, configure `DATABASE_URL`, and skip the Docker command. Do not run migrations against a production or shared database unless you intend to change it.

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:4000`
- API documentation: `http://localhost:4000/docs`

### Environment files and secrets

`.env.example` is intentionally a public setup template and must contain placeholders, never real passwords, connection strings, or API keys. Copy it locally to create `.env`; the actual `.env` files are ignored by Git. Keep backend-only secrets, including `SUPABASE_SERVICE_ROLE_KEY`, in `apps\backend\.env` and never in frontend variables.

Document storage defaults to the backend's private local `private-documents` directory. For Supabase Storage, create a **private** bucket and configure `DOCUMENT_STORAGE_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET` in `apps\backend\.env`.

For an administrator account, set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` in `apps\backend\.env`, then run:

```powershell
npm run db:bootstrap
```

## Development checks

```powershell
npm run typecheck
npm run build
npm run test
npm run lint
```

## Documentation

- [System flowcharts](docs/10-SYSTEM-FLOWCHARTS.md)
- [Database design](docs/11-DATABASE-DESIGN.md)
- [API specification](docs/12-API-SPECIFICATION.md)
- [Project registration and review guide](docs/13-PROJECT-WORKFLOWS.md)
