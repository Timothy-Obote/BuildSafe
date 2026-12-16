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

## FLOWCHART 3 — Future Developer Project Registration

```mermaid
flowchart TD
 A([Start]) --> B[Developer Logs In]
 B --> C[Open Developer Dashboard]
 C --> D[Start Project Registration]
 D --> E[Enter Project Information]
 E --> F[Upload Required Documents]
 F --> G[Submit Project]
 G --> H[System Records Submission]
 H --> I[Project Awaits Authority Review]
 I --> J([End])
```
This workflow is planned for Milestone 2 and is not implemented in Milestone 1.

## FLOWCHART 4 — Future Authority Verification

```mermaid
flowchart TD
 A([Project Submitted]) --> B[Receive Project Information]
 B --> C[Run Preliminary Validation]
 C --> D{Information Complete?}
 D -->|No| E[Flag Missing Information]
 E --> F[Request Additional Information]
 F --> G[Developer Responds]
 G --> C
 D -->|Yes| H[Send for Human Verification]
 H --> I[Officer Reviews Documents]
 I --> J{Verification Decision}
 J -->|More Information Needed| F
 J -->|Verified| K[Record Verification Outcome]
 J -->|Not Verified| L[Record Review Outcome]
 K --> M([End])
 L --> M
```
Automated checks never replace qualified engineering assessment or statutory approval.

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
