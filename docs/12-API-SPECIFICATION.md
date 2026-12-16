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
