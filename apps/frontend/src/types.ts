export type AccountStatus = "PENDING" | "ACTIVE" | "SUSPENDED" | "DEACTIVATED";

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber?: string | null;
  accountStatus: AccountStatus;
  roles: string[];
  permissions: string[];
}

export type ProjectStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "INFORMATION_REQUESTED"
  | "RESUBMITTED"
  | "WITHDRAWN";

export type ConstructionStatus = "NOT_STARTED" | "IN_PROGRESS" | "PAUSED" | "COMPLETED";
export type ProjectDocumentType =
  | "COUNTY_BUILDING_APPROVAL"
  | "NCA_REGISTRATION_EVIDENCE"
  | "ARCHITECTURAL_DRAWINGS"
  | "STRUCTURAL_DRAWINGS"
  | "ARCHITECT_DETAILS"
  | "STRUCTURAL_ENGINEER_DETAILS"
  | "CONTRACTOR_DETAILS"
  | "OTHER";

export interface ProjectMember {
  id?: string;
  fullName: string;
  organizationName?: string | null;
  professionalRole: string;
  registrationNumber?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
}

export interface ProjectVersion {
  id: string;
  versionNumber: number;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
  status: "CURRENT" | "SUPERSEDED";
  uploader?: { id: string; firstName: string; lastName: string };
}

export interface ProjectDocument {
  id: string;
  projectId: string;
  documentType: ProjectDocumentType;
  documentName: string;
  description?: string | null;
  uploadedAt: string;
  currentVersion: ProjectVersion | null;
  versions?: ProjectVersion[];
}

export interface ProjectActivity {
  id: string;
  type: string;
  message: string;
  createdAt: string;
  actor: { id: string; firstName: string; lastName: string } | null;
}

export interface ProjectReviewRequest {
  id: string;
  message: string;
  response?: string | null;
  status: "OPEN" | "RESPONDED" | "CLOSED";
  createdAt: string;
  respondedAt?: string | null;
  requester?: { id: string; firstName: string; lastName: string };
  responder?: { id: string; firstName: string; lastName: string } | null;
}

export interface ProjectDeveloper {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber?: string | null;
}

export interface ProjectListItem {
  id: string;
  reference: string;
  name: string;
  projectType: string;
  constructionType: string;
  status: ProjectStatus;
  constructionStatus: ConstructionStatus;
  county: string;
  subCounty: string | null;
  ward: string | null;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
  developer: ProjectDeveloper;
  _count: { documents: number };
  reviewRequests: Array<{ id: string; message: string; createdAt: string }>;
}

export interface ProjectDetail extends Omit<ProjectListItem, "_count" | "reviewRequests"> {
  description: string | null;
  intendedUse: string;
  developerId: string;
  developerOrganization: string | null;
  siteAddress: string;
  latitude: number | null;
  longitude: number | null;
  parcelNumber: string | null;
  estimatedStartDate: string | null;
  estimatedCompletionDate: string | null;
  numberOfFloors: number | null;
  createdBy: string;
  updatedBy: string | null;
  developer: ProjectDeveloper;
  members: ProjectMember[];
  documents: ProjectDocument[];
  activities: ProjectActivity[];
  reviewRequests: ProjectReviewRequest[];
}

export interface Paginated<T> {
  projects: T[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export interface ProjectDraftPayload {
  name: string;
  description?: string | null;
  projectType: string;
  constructionType: string;
  intendedUse: string;
  developerOrganization?: string | null;
  constructionStatus: ConstructionStatus;
  siteAddress: string;
  county: string;
  subCounty?: string | null;
  ward?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  parcelNumber?: string | null;
  estimatedStartDate?: string | null;
  estimatedCompletionDate?: string | null;
  numberOfFloors?: number | null;
  members: ProjectMember[];
}
