# System Flowcharts

## FLOWCHART 1 — Overall System Architecture

```mermaid
flowchart TD
 A[BuildSafe Web Application] --> B{User Type}
 B --> C[Developer]
 B --> D[Authority Officer]
 B --> E[Inspector]
 B --> F[Public User]
 B --> G[Super Administrator]
 C --> H[Role-specific Interface]
 D --> H
 E --> H
 F --> H
 G --> I[Administration Dashboard]
 H --> J[Backend API]
 I --> J
 J --> K[Authentication and RBAC]
 J --> L[Business Modules]
 L --> M[(PostgreSQL/PostGIS)]
 L --> N[Document Storage]
 L --> O[Audit Logging]
```

## FLOWCHART 2 — Registration and Authentication

```mermaid
flowchart TD
 A([Start]) --> B[Open BuildSafe]
 B --> C{Existing account?}
 C -->|No| D[Register Account]
 D --> E[Validate Registration]
 E --> F{Valid details?}
 F -->|No| D
 F -->|Yes| G[Create Active User and Assign Permitted Role]
 C -->|Yes| H[Enter Login Credentials]
 G --> H
 H --> I[Verify Argon2id Password]
 I --> J{Authentication successful and account active?}
 J -->|No| K[Display Generic Error]
 K --> H
 J -->|Yes| L[Rotate Session and Create HTTP-only Cookie]
 L --> M[Load Roles and Permissions]
 M --> N[Load Authorised Dashboard]
 N --> O([End])
```

## FLOWCHART 3 — Developer Project Registration

```mermaid
flowchart TD
 A([Start]) --> B[Developer Logs In]
 B --> C[Create or Edit Draft]
 C --> D[Enter Project and Team Details]
 D --> E[Upload Private Versioned Documents]
 E --> F{Ready to submit?}
 F -->|No| C
 F -->|Yes| G[Submit for Administrative Review]
 G --> H[Record Status and Activity]
 H --> I[Project Awaits Authorized Officer]
 I --> J([End])
```

## FLOWCHART 4 — Administrative Project Review

```mermaid
flowchart TD
 A([Project Submitted]) --> B[Receive Project Information]
 B --> C[Authorized Officer Starts Review]
 C --> D[Review Project Details and Documents]
 D --> E{More information needed?}
 E -->|Yes| F[Record Request]
 F --> G[Developer Responds and Resubmits]
 G --> C
 E -->|No| H[Record Administrative Observation]
 H --> I[Continue Outside the Current Workflow]
 I --> J([End])
```
BuildSafe does not record an approval decision. This workflow is administrative and does not replace statutory approval or qualified engineering assessment.

## FLOWCHART 5 — Future Public Reporting

```mermaid
flowchart TD
 A([Start]) --> B[Public User Opens Portal]
 B --> C[Submit Construction Concern]
 C --> D[Enter General Location and Details]
 D --> E[Submit Report]
 E --> F[Validate Submission]
 F --> G{Valid Report?}
 G -->|No| H[Request Correction]
 H --> C
 G -->|Yes| I[Record Report]
 I --> J[Moderation and Authority Review]
 J --> K[Determine Appropriate Follow-up]
 K --> L([End])
```
