# Testing Strategy

Vitest verifies backend health and authentication/authorisation behaviour with an isolated test database. React Testing Library verifies form validation and protected-route behaviour. Production builds and type checks verify compilation. Docker PostgreSQL is required for migration and database integration tests and must never be production data.
