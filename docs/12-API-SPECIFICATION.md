# API Specification

The API is served from `/api/v1`; Swagger UI is available at `/docs` in development.

Success responses use `{ "success": true, "message": "...", "data": {} }`. Errors use `{ "success": false, "error": { "code": "...", "message": "...", "details": {} } }`.

- `GET /health`
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- `POST /api/v1/auth/forgot-password`
- `POST /api/v1/auth/reset-password`
- `GET /api/v1/users`
- `POST /api/v1/users`
- `GET /api/v1/users/:id`
- `PATCH /api/v1/users/:id`
- `PUT /api/v1/users/:id/roles`
- `GET /api/v1/roles`
- `GET /api/v1/audit-logs`

## Project registration and review

Project routes require an authenticated session and enforce project-specific permissions and ownership on the backend.

- `GET /api/v1/projects` — list owned or authorized projects; supports `page`, `limit`, `search`, `status`, `county`, `subCounty`, and `ward`.
- `POST /api/v1/projects` — create a draft with project, site, and team details.
- `GET /api/v1/projects/:id` — get authorized project details, document metadata, current and prior versions, activity, and information requests.
- `PATCH /api/v1/projects/:id` — update an owned draft using `expectedUpdatedAt` for conflict detection.
- `POST /api/v1/projects/:id/submit` — submit a draft for administrative review.
- `POST /api/v1/projects/:id/withdraw` — withdraw an eligible project with a recorded reason.
- `GET /api/v1/projects/:id/history` — read authorized activity and review history.
- `POST /api/v1/projects/:id/reviews/start` — start review of a submitted or resubmitted project.
- `POST /api/v1/projects/:id/reviews/observations` — record an observation while under review.
- `POST /api/v1/projects/:id/reviews/request-information` — request information while under review.
- `POST /api/v1/projects/:id/reviews/respond` — respond to an open information request and resubmit; accepts optional project changes and the expected project update timestamp.

## Project documents

Document upload routes accept multipart form data with a `file`, `documentType`, `documentName`, and optional `description`. PDF, PNG, and JPEG file signatures are checked; the configured server-side limit defaults to 10 MB. Files are stored privately and responses contain metadata, not storage keys.

- `GET /api/v1/projects/:id/documents` — list authorized document metadata.
- `POST /api/v1/projects/:id/documents` — upload a document to a draft or information-requested project.
- `GET /api/v1/projects/:id/documents/:documentId` — read document metadata and version history.
- `GET /api/v1/projects/:id/documents/:documentId/versions` — list versions.
- `POST /api/v1/projects/:id/documents/:documentId/versions` — add an immutable version to an eligible project.
- `GET /api/v1/projects/:id/documents/:documentId/versions/:versionId/download` — download an authorized version; responses are private and non-cacheable.

Administrative review is not statutory approval or structural safety certification. Malware scanning is not currently provided.
