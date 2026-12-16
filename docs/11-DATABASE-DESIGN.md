# Database Design

The database contains users, roles, permissions, user-role assignments, role-permission assignments, sessions, password reset tokens, audit logs, projects, project members, document metadata and versions, project activity, and information requests. UUID identifiers and foreign keys maintain integrity. Password, session and reset secret values are stored only as hashes.

Project site coordinates are stored as a latitude/longitude pair and a PostGIS `geography(Point, 4326)` value. Database checks constrain coordinate ranges, require coordinate pairs, constrain floor counts, and validate estimated date ranges. Document bytes are kept in private local or Supabase object storage; PostgreSQL stores generated storage keys and metadata, not the file contents.

```mermaid
erDiagram
 USER ||--o{ USER_ROLE : has
 ROLE ||--o{ USER_ROLE : assigned
 ROLE ||--o{ ROLE_PERMISSION : grants
 PERMISSION ||--o{ ROLE_PERMISSION : included
 USER ||--o{ SESSION : owns
 USER ||--o{ PASSWORD_RESET_TOKEN : requests
 USER o|--o{ AUDIT_LOG : creates
 USER ||--o{ PROJECT : develops
 PROJECT ||--o{ PROJECT_MEMBER : includes
 PROJECT ||--o{ PROJECT_DOCUMENT : contains
 PROJECT_DOCUMENT ||--o{ PROJECT_DOCUMENT_VERSION : versions
 PROJECT ||--o{ PROJECT_ACTIVITY : records
 PROJECT ||--o{ PROJECT_REVIEW_REQUEST : requests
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
 PROJECT { uuid id PK string project_reference UK uuid developer_id FK string project_status }
 PROJECT_MEMBER { uuid id PK uuid project_id FK uuid user_id FK }
 PROJECT_DOCUMENT { uuid id PK uuid project_id FK uuid current_version_id FK }
 PROJECT_DOCUMENT_VERSION { uuid id PK uuid document_id FK string storage_key UK int version_number }
 PROJECT_ACTIVITY { uuid id PK uuid project_id FK uuid actor_user_id FK string type }
 PROJECT_REVIEW_REQUEST { uuid id PK uuid project_id FK uuid requested_by FK string status }
```

`ProjectStatus` models the draft, submission, review, information-request, resubmission, and withdrawal lifecycle. The lifecycle records administrative progress; it is not a permit or a safety certification.
