# Project registration and review guide

## Developer workflow

1. Sign in with an account that has project creation permission and open **My projects**.
2. Select **Register a project**. Enter the project, intended use, site location, and optional project-team details.
3. Save a draft if you need to finish later. Draft edits use a concurrency check; refresh if another update has been saved since the page was loaded.
4. Upload supporting documents as PDF, PNG, or JPEG. Each document is private and versioned. Uploading a replacement creates a new version while retaining earlier versions.
5. Review the project summary and choose **Submit for administrative review**. The project enters the authority review queue and its submitted details become read-only.
6. If an officer requests information, open the project, review the request, update the details or documents as appropriate, enter a written response, and choose **Respond and resubmit**.
7. Download current or earlier document versions and follow status changes in the project history.

Project drafts can be withdrawn with a reason where the current status permits it. A project under active review cannot be withdrawn through this workflow.

## Authority workflow

1. Open **Project reviews** to search and filter the submissions available to your role.
2. Open a project to inspect its registration details, team, private documents, and history.
3. Start review for a submitted or resubmitted project.
4. Record administrative observations, or request additional information with a clear explanation. An information request moves the project to **Information requested** and is visible to its developer.
5. Review the developer's response and resubmitted details when they return to the queue.

The current workflow records administrative progress and observations. It does not record or imply statutory approval, issue a permit, or certify structural safety.

## Status reference

| Status | Meaning |
| --- | --- |
| Draft | The developer is preparing project details and documents. |
| Submitted | The project is awaiting an authorized officer. |
| Under review | An authorized officer has started administrative review. |
| Information requested | The developer needs to respond to an officer's request. |
| Resubmitted | The developer responded; the project awaits continued review. |
| Withdrawn | The project was withdrawn with a recorded reason. |

## Storage and file safety

By default, the backend stores document files in its private local storage directory. For hosted storage, configure a private Supabase Storage bucket and set the provider, project URL, service-role key, and bucket name in `apps\backend\.env`. Never expose the service-role key to the browser or commit it.

The API limits upload size using `DOCUMENT_MAX_FILE_SIZE_MB` (10 MB by default, configurable up to 50 MB) and validates extensions, MIME declarations, and file signatures. Malware scanning is not implemented yet; use trusted source files and plan an external scanning integration before production use.
