# Non-Functional Requirements

- Security: Argon2id passwords, hashed session and reset tokens, HTTP-only cookies, CORS allowlisting, origin/header CSRF checks and backend authorisation.
- Integrity: PostgreSQL foreign keys, unique constraints and append-only audit records.
- Availability: Development services use Docker health checks; production availability targets are not yet certified.
- Performance: Initial API list endpoints use pagination and indexed database fields.
- Maintainability: Modular monolith with independently defined backend modules and typed frontend services.
- Usability: Responsive navigation, clear empty states and form validation.
- Accessibility: Semantic labels, keyboard-accessible controls and readable civic colour contrast.
