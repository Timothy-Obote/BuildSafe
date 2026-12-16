# Database Design

The Milestone 1 database contains users, roles, permissions, user-role assignments, role-permission assignments, sessions, password reset tokens and audit logs. UUID identifiers and foreign keys maintain integrity. Password, session and reset secret values are stored only as hashes.

```mermaid
erDiagram
 USER ||--o{ USER_ROLE : has
 ROLE ||--o{ USER_ROLE : assigned
 ROLE ||--o{ ROLE_PERMISSION : grants
 PERMISSION ||--o{ ROLE_PERMISSION : included
 USER ||--o{ SESSION : owns
 USER ||--o{ PASSWORD_RESET_TOKEN : requests
 USER o|--o{ AUDIT_LOG : creates
 USER {
  uuid id PK
  string email UK
  string password_hash
  string account_status
 }
 ROLE { uuid id PK string name UK }
 PERMISSION { uuid id PK string name UK }
 USER_ROLE { uuid user_id FK uuid role_id FK }
 ROLE_PERMISSION { uuid role_id FK uuid permission_id FK }
 SESSION { uuid id PK uuid user_id FK string session_token_hash UK }
 PASSWORD_RESET_TOKEN { uuid id PK uuid user_id FK string token_hash UK }
 AUDIT_LOG { uuid id PK uuid actor_user_id FK string action }
```
