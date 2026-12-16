import { describe, expect, it } from "vitest";
import { ProjectStatus } from "@prisma/client";
import {
  canReadProject,
  canTransitionProject,
  canUpdateProject,
  detectDocumentMime,
  makeProjectReference,
  makeStorageKey,
  safeOriginalFilename
} from "./domain";

describe("project access and workflow rules", () => {
  it("allows only valid project lifecycle transitions", () => {
    expect(canTransitionProject(ProjectStatus.DRAFT, ProjectStatus.SUBMITTED)).toBe(true);
    expect(canTransitionProject(ProjectStatus.SUBMITTED, ProjectStatus.UNDER_REVIEW)).toBe(true);
    expect(canTransitionProject(ProjectStatus.INFORMATION_REQUESTED, ProjectStatus.RESUBMITTED)).toBe(true);
    expect(canTransitionProject(ProjectStatus.DRAFT, ProjectStatus.UNDER_REVIEW)).toBe(false);
    expect(canTransitionProject(ProjectStatus.WITHDRAWN, ProjectStatus.SUBMITTED)).toBe(false);
  });

  it("limits own-project access to the owner and explicit own permission", () => {
    expect(canReadProject("developer-1", "developer-1", new Set(["projects.read.own"]))).toBe(true);
    expect(canReadProject("developer-2", "developer-1", new Set(["projects.read.own"]))).toBe(false);
    expect(canReadProject("officer-1", "developer-1", new Set(["projects.read.all"]))).toBe(true);
    expect(canUpdateProject("developer-1", "developer-1", ProjectStatus.SUBMITTED, new Set(["projects.update.own"]))).toBe(false);
  });
});

describe("project references and document validation", () => {
  it("generates unique-looking references and storage keys without user-controlled paths", () => {
    const first = makeProjectReference();
    const second = makeProjectReference();
    expect(first).not.toBe(second);
    expect(first).toMatch(/^BS-\d{4}-[0-9A-F-]{36}$/);
    const key = makeStorageKey("af1332ab-1a1b-4c0d-8be8-0edc9b3e724c", "application/pdf");
    expect(key).toMatch(/^af1332ab-1a1b-4c0d-8be8-0edc9b3e724c\/[0-9a-f-]{36}\.pdf$/);
    expect(safeOriginalFilename("../../private\\drawing.pdf")).toBe("drawing.pdf");
  });

  it("requires file signature, extension, and declared MIME type to agree", () => {
    const pdf = Buffer.from("%PDF-1.7\n", "ascii");
    expect(detectDocumentMime("drawing.pdf", "application/pdf", pdf)).toBe("application/pdf");
    expect(detectDocumentMime("drawing.png", "image/png", pdf)).toBeNull();
    expect(detectDocumentMime("drawing.pdf", "image/png", pdf)).toBeNull();
    expect(detectDocumentMime("drawing.exe", "application/octet-stream", pdf)).toBeNull();
  });
});
