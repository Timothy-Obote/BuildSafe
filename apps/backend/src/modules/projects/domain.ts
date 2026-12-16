import crypto from "node:crypto";
import path from "node:path";
import { ProjectStatus } from "@prisma/client";

const transitions: Record<ProjectStatus, ProjectStatus[]> = {
  DRAFT: ["SUBMITTED", "WITHDRAWN"],
  SUBMITTED: ["UNDER_REVIEW", "WITHDRAWN"],
  UNDER_REVIEW: ["INFORMATION_REQUESTED"],
  INFORMATION_REQUESTED: ["RESUBMITTED", "WITHDRAWN"],
  RESUBMITTED: ["UNDER_REVIEW", "WITHDRAWN"],
  WITHDRAWN: []
};

const extensionMimeTypes: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg"
};

export function canTransitionProject(from: ProjectStatus, to: ProjectStatus): boolean {
  return transitions[from].includes(to);
}

export function canReadProject(
  actorId: string,
  developerId: string,
  permissions: ReadonlySet<string>
): boolean {
  return permissions.has("projects.read.all") ||
    (developerId === actorId && permissions.has("projects.read.own"));
}

export function canUpdateProject(
  actorId: string,
  developerId: string,
  status: ProjectStatus,
  permissions: ReadonlySet<string>
): boolean {
  return actorId === developerId &&
    status === ProjectStatus.DRAFT &&
    permissions.has("projects.update.own");
}

export function makeProjectReference(): string {
  return `BS-${new Date().getUTCFullYear()}-${crypto.randomUUID().toUpperCase()}`;
}

export function makeStorageKey(projectId: string, mimeType: string): string {
  const extension = mimeType === "application/pdf" ? "pdf" : mimeType === "image/png" ? "png" : "jpg";
  return `${projectId}/${crypto.randomUUID()}.${extension}`;
}

export function safeOriginalFilename(filename: string): string {
  const baseName = filename.replace(/\\/g, "/").split("/").pop() || "document";
  const safeName = baseName.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255);
  return safeName || "document";
}

export function detectDocumentMime(
  filename: string,
  declaredMimeType: string,
  content: Buffer
): string | null {
  const extension = path.extname(filename).toLowerCase();
  const expectedMime = extensionMimeTypes[extension];
  if (!expectedMime || content.length < 4) return null;

  let detectedMime: string | null = null;
  if (content.subarray(0, 5).toString("ascii") === "%PDF-") detectedMime = "application/pdf";
  if (content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) detectedMime = "image/png";
  if (content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) detectedMime = "image/jpeg";

  const normalizedDeclared = declaredMimeType.toLowerCase();
  if (
    detectedMime !== expectedMime ||
    (normalizedDeclared !== "" && normalizedDeclared !== "application/octet-stream" && normalizedDeclared !== detectedMime)
  ) return null;
  return detectedMime;
}
