CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'INFORMATION_REQUESTED', 'RESUBMITTED', 'WITHDRAWN');
CREATE TYPE "ConstructionStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'PAUSED', 'COMPLETED');
CREATE TYPE "ProjectDocumentType" AS ENUM ('COUNTY_BUILDING_APPROVAL', 'NCA_REGISTRATION_EVIDENCE', 'ARCHITECTURAL_DRAWINGS', 'STRUCTURAL_DRAWINGS', 'ARCHITECT_DETAILS', 'STRUCTURAL_ENGINEER_DETAILS', 'CONTRACTOR_DETAILS', 'OTHER');
CREATE TYPE "DocumentVersionStatus" AS ENUM ('CURRENT', 'SUPERSEDED');
CREATE TYPE "ProjectActivityType" AS ENUM ('PROJECT_CREATED', 'PROJECT_UPDATED', 'PROJECT_SUBMITTED', 'PROJECT_WITHDRAWN', 'REVIEW_STARTED', 'REVIEW_OBSERVATION', 'INFORMATION_REQUESTED', 'DEVELOPER_RESPONSE', 'PROJECT_RESUBMITTED', 'DOCUMENT_UPLOADED', 'DOCUMENT_REPLACED', 'DOCUMENT_DOWNLOADED');
CREATE TYPE "ReviewRequestStatus" AS ENUM ('OPEN', 'RESPONDED', 'CLOSED');

CREATE TABLE "projects" (
  "id" UUID NOT NULL,
  "project_reference" TEXT NOT NULL,
  "project_name" TEXT NOT NULL,
  "project_description" TEXT,
  "project_type" TEXT NOT NULL,
  "construction_type" TEXT NOT NULL,
  "intended_use" TEXT NOT NULL,
  "developer_id" UUID NOT NULL,
  "developer_organization" TEXT,
  "project_status" "ProjectStatus" NOT NULL DEFAULT 'DRAFT',
  "construction_status" "ConstructionStatus" NOT NULL DEFAULT 'NOT_STARTED',
  "site_address" TEXT NOT NULL,
  "county" TEXT NOT NULL DEFAULT 'Nairobi',
  "sub_county" TEXT,
  "ward" TEXT,
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "location" geography(Point, 4326),
  "parcel_number" TEXT,
  "estimated_start_date" DATE,
  "estimated_completion_date" DATE,
  "number_of_floors" INTEGER,
  "created_by" UUID NOT NULL,
  "updated_by" UUID,
  "submitted_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "projects_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "projects_latitude_check" CHECK ("latitude" IS NULL OR ("latitude" >= -90 AND "latitude" <= 90)),
  CONSTRAINT "projects_longitude_check" CHECK ("longitude" IS NULL OR ("longitude" >= -180 AND "longitude" <= 180)),
  CONSTRAINT "projects_coordinates_pair_check" CHECK (("latitude" IS NULL) = ("longitude" IS NULL)),
  CONSTRAINT "projects_number_of_floors_check" CHECK ("number_of_floors" IS NULL OR "number_of_floors" > 0),
  CONSTRAINT "projects_date_range_check" CHECK ("estimated_start_date" IS NULL OR "estimated_completion_date" IS NULL OR "estimated_completion_date" >= "estimated_start_date")
);
CREATE UNIQUE INDEX "projects_project_reference_key" ON "projects"("project_reference");
CREATE INDEX "projects_developer_id_project_status_idx" ON "projects"("developer_id", "project_status");
CREATE INDEX "projects_project_status_submitted_at_idx" ON "projects"("project_status", "submitted_at");
CREATE INDEX "projects_county_sub_county_ward_idx" ON "projects"("county", "sub_county", "ward");
CREATE INDEX "projects_created_at_idx" ON "projects"("created_at");
CREATE INDEX "projects_location_idx" ON "projects" USING GIST ("location");

CREATE TABLE "project_members" (
  "id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "user_id" UUID,
  "full_name" TEXT NOT NULL,
  "organization_name" TEXT,
  "professional_role" TEXT NOT NULL,
  "registration_number" TEXT,
  "email" TEXT,
  "phone_number" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "project_members_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "project_members_project_id_idx" ON "project_members"("project_id");
CREATE INDEX "project_members_user_id_idx" ON "project_members"("user_id");

CREATE TABLE "project_documents" (
  "id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "document_type" "ProjectDocumentType" NOT NULL,
  "document_name" TEXT NOT NULL,
  "description" TEXT,
  "uploaded_by" UUID NOT NULL,
  "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "current_version_id" UUID,
  CONSTRAINT "project_documents_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "project_documents_project_id_document_type_idx" ON "project_documents"("project_id", "document_type");

CREATE TABLE "project_document_versions" (
  "id" UUID NOT NULL,
  "document_id" UUID NOT NULL,
  "version_number" INTEGER NOT NULL,
  "storage_key" TEXT NOT NULL,
  "original_filename" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "file_size" INTEGER NOT NULL,
  "uploaded_by" UUID NOT NULL,
  "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" "DocumentVersionStatus" NOT NULL DEFAULT 'CURRENT',
  CONSTRAINT "project_document_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_document_versions_number_check" CHECK ("version_number" > 0),
  CONSTRAINT "project_document_versions_size_check" CHECK ("file_size" > 0)
);
CREATE UNIQUE INDEX "project_document_versions_storage_key_key" ON "project_document_versions"("storage_key");
CREATE UNIQUE INDEX "project_document_versions_document_id_version_number_key" ON "project_document_versions"("document_id", "version_number");
CREATE INDEX "project_document_versions_document_id_uploaded_at_idx" ON "project_document_versions"("document_id", "uploaded_at");
CREATE UNIQUE INDEX "project_documents_current_version_id_key" ON "project_documents"("current_version_id");

CREATE TABLE "project_activities" (
  "id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "actor_user_id" UUID,
  "type" "ProjectActivityType" NOT NULL,
  "message" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_activities_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "project_activities_project_id_created_at_idx" ON "project_activities"("project_id", "created_at");
CREATE INDEX "project_activities_actor_user_id_idx" ON "project_activities"("actor_user_id");

CREATE TABLE "project_review_requests" (
  "id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "requested_by" UUID NOT NULL,
  "message" TEXT NOT NULL,
  "response" TEXT,
  "responded_by" UUID,
  "status" "ReviewRequestStatus" NOT NULL DEFAULT 'OPEN',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "responded_at" TIMESTAMP(3),
  CONSTRAINT "project_review_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "project_review_requests_project_id_status_created_at_idx" ON "project_review_requests"("project_id", "status", "created_at");

ALTER TABLE "projects" ADD CONSTRAINT "projects_developer_id_fkey" FOREIGN KEY ("developer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "projects" ADD CONSTRAINT "projects_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "projects" ADD CONSTRAINT "projects_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "project_documents" ADD CONSTRAINT "project_documents_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_documents" ADD CONSTRAINT "project_documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "project_document_versions" ADD CONSTRAINT "project_document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "project_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_document_versions" ADD CONSTRAINT "project_document_versions_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "project_documents" ADD CONSTRAINT "project_documents_current_version_id_fkey" FOREIGN KEY ("current_version_id") REFERENCES "project_document_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "project_activities" ADD CONSTRAINT "project_activities_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_activities" ADD CONSTRAINT "project_activities_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "project_review_requests" ADD CONSTRAINT "project_review_requests_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_review_requests" ADD CONSTRAINT "project_review_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "project_review_requests" ADD CONSTRAINT "project_review_requests_responded_by_fkey" FOREIGN KEY ("responded_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
