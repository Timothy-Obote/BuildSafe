import type {
  AuthUser,
  Paginated,
  ProjectActivity,
  ProjectDetail,
  ProjectDocument,
  ProjectDraftPayload,
  ProjectListItem,
  ProjectReviewRequest,
  ProjectVersion
} from "../types";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      "X-BuildSafe-CSRF": "1",
      ...options.headers
    }
  });
  const payload = await response.json() as { data: T; error?: { message?: string } };
  if (!response.ok) throw new Error(payload.error?.message || "The request could not be completed");
  return payload.data;
}

function projectPath(id: string): string {
  return `/api/v1/projects/${encodeURIComponent(id)}`;
}

export const api = {
  me: () => request<AuthUser>("/api/v1/auth/me"),
  login: (email: string, password: string) => request<any>("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  register: (body: Record<string, string>) => request<any>("/api/v1/auth/register", { method: "POST", body: JSON.stringify(body) }),
  logout: () => request<null>("/api/v1/auth/logout", { method: "POST" }),
  forgotPassword: (email: string) => request<null>("/api/v1/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }),
  resetPassword: (token: string, password: string) => request<null>("/api/v1/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) }),
  users: (params = "") => request<any>(`/api/v1/users${params}`),
  roles: () => request<any[]>("/api/v1/roles"),
  createUser: (body: object) => request<any>("/api/v1/users", { method: "POST", body: JSON.stringify(body) }),
  updateUser: (id: string, body: object) => request<any>(`/api/v1/users/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  updateRoles: (id: string, roleNames: string[]) => request<any>(`/api/v1/users/${id}/roles`, { method: "PUT", body: JSON.stringify({ roleNames }) }),
  auditLogs: (params = "") => request<any>(`/api/v1/audit-logs${params}`),
  projects: (params: string | URLSearchParams = "") => {
    const query = params.toString();
    return request<Paginated<ProjectListItem>>(`/api/v1/projects${query ? `?${query.replace(/^\?/, "")}` : ""}`);
  },
  project: (id: string) => request<ProjectDetail>(projectPath(id)),
  createProject: (body: ProjectDraftPayload) =>
    request<{ id: string; reference: string }>(
      "/api/v1/projects",
      { method: "POST", body: JSON.stringify(body) }
    ),
  updateProject: (id: string, body: ProjectDraftPayload, expectedUpdatedAt: string) =>
    request<{ id: string; reference: string; updatedAt: string }>(
      projectPath(id),
      { method: "PATCH", body: JSON.stringify({ ...body, expectedUpdatedAt }) }
    ),
  submitProject: (id: string) =>
    request<{ id: string; status: string; submittedAt: string }>(
      `${projectPath(id)}/submit`,
      { method: "POST", body: JSON.stringify({}) }
    ),
  withdrawProject: (id: string, reason: string) =>
    request<{ id: string; status: string }>(
      `${projectPath(id)}/withdraw`,
      { method: "POST", body: JSON.stringify({ reason }) }
    ),
  projectHistory: (id: string) =>
    request<{ activities: ProjectActivity[]; informationRequests: ProjectReviewRequest[] }>(`${projectPath(id)}/history`),
  startProjectReview: (id: string) =>
    request<{ id: string; status: string }>(`${projectPath(id)}/reviews/start`, { method: "POST", body: JSON.stringify({}) }),
  addProjectObservation: (id: string, message: string) =>
    request<{ id: string; createdAt: string }>(
      `${projectPath(id)}/reviews/observations`,
      { method: "POST", body: JSON.stringify({ message }) }
    ),
  requestProjectInformation: (id: string, message: string) =>
    request<{ id: string; status: string; createdAt: string }>(
      `${projectPath(id)}/reviews/request-information`,
      { method: "POST", body: JSON.stringify({ message }) }
    ),
  respondToProjectRequest: (
    id: string,
    body: { requestId: string; response: string; expectedUpdatedAt: string; changes: ProjectDraftPayload }
  ) =>
    request<{ id: string; status: string }>(
      `${projectPath(id)}/reviews/respond`,
      { method: "POST", body: JSON.stringify(body) }
    ),
  uploadProjectDocument: (id: string, body: {
    file: File;
    documentType: string;
    documentName: string;
    description?: string;
    replaceDocumentId?: string;
  }) => {
    const form = new FormData();
    form.append("file", body.file);
    form.append("documentType", body.documentType);
    form.append("documentName", body.documentName);
    if (body.description) form.append("description", body.description);
    const path = body.replaceDocumentId
      ? `${projectPath(id)}/documents/${encodeURIComponent(body.replaceDocumentId)}/versions`
      : `${projectPath(id)}/documents`;
    return request<ProjectDocument | ProjectVersion>(path, { method: "POST", body: form });
  },
  downloadProjectDocument: async (id: string, documentId: string, versionId: string) => {
    const response = await fetch(
      `${API_URL}${projectPath(id)}/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/download`,
      { credentials: "include", headers: { "X-BuildSafe-CSRF": "1" } }
    );
    if (!response.ok) {
      const payload = await response.json() as { error?: { message?: string } };
      throw new Error(payload.error?.message || "The document could not be downloaded");
    }
    const disposition = response.headers.get("Content-Disposition") || "";
    const encodedFilename = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    let filename = "document";
    if (encodedFilename) {
      try {
        filename = decodeURIComponent(encodedFilename);
      } catch {
        throw new Error("The server returned an invalid document filename");
      }
    }
    return { blob: await response.blob(), filename };
  }
};
