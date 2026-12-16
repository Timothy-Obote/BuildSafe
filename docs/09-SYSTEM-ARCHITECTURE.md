# System Architecture

BuildSafe uses a modular monolith:

- React frontend communicates with versioned REST endpoints.
- Fastify handles validation, authentication, RBAC and audit hooks.
- Prisma provides PostgreSQL access and migrations.
- PostgreSQL/PostGIS persists system and future spatial records.
- Future document storage remains outside database columns.

```mermaid
flowchart LR
  UI[React Web Application] --> API[Fastify REST API]
  API --> Auth[Authentication and RBAC]
  API --> Users[User Module]
  API --> Audit[Audit Module]
  Users --> Prisma[Prisma ORM]
  Auth --> Prisma
  Audit --> Prisma
  Prisma --> DB[(PostgreSQL/PostGIS)]
```
