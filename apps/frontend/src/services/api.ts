const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-BuildSafe-CSRF": "1", ...options.headers }
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message || "The request could not be completed");
  return payload.data as T;
}

export const api = {
  me: () => request<any>("/api/v1/auth/me"),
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
  auditLogs: (params = "") => request<any>(`/api/v1/audit-logs${params}`)
};
