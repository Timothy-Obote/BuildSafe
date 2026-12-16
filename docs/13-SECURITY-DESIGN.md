# Security Design

Passwords use Argon2id. Session and password reset tokens are random high-entropy values stored only as SHA-256 hashes. Sessions are HTTP-only, cookie-based and revoked on login rotation and logout. Suspended or deactivated users lose protected access. Login endpoints are rate limited and authentication failures use generic messages.

CORS is allowlisted. Mutating requests in production require an allowed origin and a CSRF marker header. All administrative endpoints verify session, role and permission in the backend. Audit metadata is filtered at the application level and must never contain passwords or session tokens.
