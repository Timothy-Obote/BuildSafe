import {
  ConstructionStatus,
  Prisma,
  PrismaClient,
  ProjectActivityType,
  ProjectDocumentType,
  ProjectStatus,
  ReviewRequestStatus
} from "@prisma/client";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuditLogger, SessionUser } from "../../app";
import { canReadProject, canTransitionProject, canUpdateProject, detectDocumentMime, makeProjectReference, makeStorageKey, safeOriginalFilename } from "./domain";
import type { PrivateDocumentStorage } from "./storage";

declare module "fastify" {
  interface FastifyRequest {
    projectActor: SessionUser | null;
    parts(options?: { limits?: { files?: number; fields?: number; fileSize?: number } }): AsyncIterableIterator<UploadPart>;
  }
}

type UploadPart =
  | { type: "file"; filename: string; mimetype: string; fieldname: string; toBuffer(): Promise<Buffer> }
  | { type: "field"; fieldname: string; value: unknown };

interface ProjectRoutesOptions {
  prisma: PrismaClient;
  getSessionUser: (request: FastifyRequest) => Promise<SessionUser | null>;
  permissionNames: (user: SessionUser) => Set<string>;
  audit: AuditLogger;
  storage: PrivateDocumentStorage;
  maxFileBytes: number;
}

const success = (reply: FastifyReply, data: unknown, message = "Request completed successfully", status = 200) =>
  reply.code(status).send({ success: true, message, data });

const failure = (reply: FastifyReply, status: number, code: string, message: string) =>
  reply.code(status).send({ success: false, error: { code, message } });

const coordinates = {
  latitude: z.number().finite().min(-90).max(90).nullable().optional(),
  longitude: z.number().finite().min(-180).max(180).nullable().optional()
};

const projectMemberSchema = z.object({
  fullName: z.string().trim().min(1).max(200),
  organizationName: z.string().trim().max(200).nullable().optional(),
  professionalRole: z.string().trim().min(1).max(100),
  registrationNumber: z.string().trim().max(100).nullable().optional(),
  email: z.string().email().max(255).nullable().optional(),
  phoneNumber: z.string().trim().max(40).nullable().optional()
}).strict();

const nullableDate = z.iso.date().nullable().optional();
const projectFields = {
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(5000).nullable().optional(),
  projectType: z.string().trim().min(1).max(100),
  constructionType: z.string().trim().min(1).max(100),
  intendedUse: z.string().trim().min(1).max(150),
  developerOrganization: z.string().trim().max(200).nullable().optional(),
  constructionStatus: z.nativeEnum(ConstructionStatus).optional(),
  siteAddress: z.string().trim().min(1).max(500),
  county: z.string().trim().min(1).max(100).default("Nairobi"),
  subCounty: z.string().trim().max(150).nullable().optional(),
  ward: z.string().trim().max(150).nullable().optional(),
  ...coordinates,
  parcelNumber: z.string().trim().max(100).nullable().optional(),
  estimatedStartDate: nullableDate,
  estimatedCompletionDate: nullableDate,
  numberOfFloors: z.number().int().positive().max(300).nullable().optional()
};

const projectFieldsSchema = z.object(projectFields);
const createProjectSchema = projectFieldsSchema.extend({
  members: z.array(projectMemberSchema).max(50).default([])
}).strict().refine(
  (value) => (value.latitude == null) === (value.longitude == null),
  { message: "Latitude and longitude must be provided together", path: ["latitude"] }
);

const updateProjectSchema = projectFieldsSchema.partial().extend({
  members: z.array(projectMemberSchema).max(50).optional(),
  expectedUpdatedAt: z.string().datetime()
}).strict();

const responseProjectChangesSchema = projectFieldsSchema.partial().extend({
  members: z.array(projectMemberSchema).max(50).optional()
}).strict();
const uploadedPartSchema = z.object({
  documentType: z.nativeEnum(ProjectDocumentType),
  documentName: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).optional()
});

const projectIdSchema = z.object({ id: z.string().uuid() });
const documentParamsSchema = z.object({ id: z.string().uuid(), documentId: z.string().uuid() });
const versionParamsSchema = z.object({ id: z.string().uuid(), documentId: z.string().uuid(), versionId: z.string().uuid() });
type UploadReadResult =
  | { ok: false; error: string }
  | { ok: true; upload: { filename: string; mimeType: string; buffer: Buffer }; metadata: z.infer<typeof uploadedPartSchema> };

const projectDetailInclude = {
  developer: { select: { id: true, email: true, firstName: true, lastName: true, phoneNumber: true } },
  members: { orderBy: { createdAt: "asc" as const } },
  documents: {
    orderBy: { uploadedAt: "desc" as const },
    include: {
      currentVersion: {
        select: {
          id: true,
          versionNumber: true,
          originalFilename: true,
          mimeType: true,
          fileSize: true,
          uploadedAt: true,
          status: true,
          uploader: { select: { id: true, firstName: true, lastName: true } }
        }
      },
      versions: {
        orderBy: { versionNumber: "desc" as const },
        select: {
          id: true,
          versionNumber: true,
          originalFilename: true,
          mimeType: true,
          fileSize: true,
          uploadedAt: true,
          status: true,
          uploader: { select: { id: true, firstName: true, lastName: true } }
        }
      }
    }
  },
  activities: {
    orderBy: { createdAt: "desc" as const },
    include: { actor: { select: { id: true, firstName: true, lastName: true } } }
  },
  reviewRequests: {
    orderBy: { createdAt: "desc" as const },
    include: {
      requester: { select: { id: true, firstName: true, lastName: true } },
      responder: { select: { id: true, firstName: true, lastName: true } }
    }
  }
} satisfies Prisma.ProjectInclude;

type ProjectDetail = Prisma.ProjectGetPayload<{ include: typeof projectDetailInclude }>;

function actorOf(request: FastifyRequest): SessionUser | null {
  return request.projectActor;
}

function projectChanges(data: z.infer<typeof responseProjectChangesSchema>) {
  const { members: _members, ...fields } = data;
  return {
    ...(fields.name !== undefined && { name: fields.name }),
    ...(fields.description !== undefined && { description: fields.description }),
    ...(fields.projectType !== undefined && { projectType: fields.projectType }),
    ...(fields.constructionType !== undefined && { constructionType: fields.constructionType }),
    ...(fields.intendedUse !== undefined && { intendedUse: fields.intendedUse }),
    ...(fields.developerOrganization !== undefined && { developerOrganization: fields.developerOrganization }),
    ...(fields.constructionStatus !== undefined && { constructionStatus: fields.constructionStatus }),
    ...(fields.siteAddress !== undefined && { siteAddress: fields.siteAddress }),
    ...(fields.county !== undefined && { county: fields.county }),
    ...(fields.subCounty !== undefined && { subCounty: fields.subCounty }),
    ...(fields.ward !== undefined && { ward: fields.ward }),
    ...(fields.latitude !== undefined && { latitude: fields.latitude }),
    ...(fields.longitude !== undefined && { longitude: fields.longitude }),
    ...(fields.parcelNumber !== undefined && { parcelNumber: fields.parcelNumber }),
    ...(fields.estimatedStartDate !== undefined && { estimatedStartDate: fields.estimatedStartDate ? new Date(`${fields.estimatedStartDate}T00:00:00.000Z`) : null }),
    ...(fields.estimatedCompletionDate !== undefined && { estimatedCompletionDate: fields.estimatedCompletionDate ? new Date(`${fields.estimatedCompletionDate}T00:00:00.000Z`) : null }),
    ...(fields.numberOfFloors !== undefined && { numberOfFloors: fields.numberOfFloors })
  };
}

function serializeProject(project: ProjectDetail) {
  return {
    ...project,
    documents: project.documents.map((document) => ({
      id: document.id,
      projectId: document.projectId,
      documentType: document.documentType,
      documentName: document.documentName,
      description: document.description,
      uploadedAt: document.uploadedAt,
      currentVersion: document.currentVersion,
      versions: document.versions
    }))
  };
}

async function addActivity(
  tx: Prisma.TransactionClient,
  projectId: string,
  actorUserId: string | null,
  type: ProjectActivityType,
  message: string,
  metadata: Prisma.InputJsonValue = {}
) {
  await tx.projectActivity.create({ data: { projectId, actorUserId, type, message, metadata } });
}

async function lockWritableProject(tx: Prisma.TransactionClient, projectId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ project_status: ProjectStatus }>>`
    SELECT "project_status" FROM "projects" WHERE "id" = ${projectId}::uuid FOR UPDATE
  `;
  return rows.length === 1 &&
    (rows[0].project_status === ProjectStatus.DRAFT ||
      rows[0].project_status === ProjectStatus.INFORMATION_REQUESTED);
}

const routes: FastifyPluginAsync<ProjectRoutesOptions> = async (app, options) => {
  const { prisma, permissionNames, audit, storage, maxFileBytes } = options;
  app.decorateRequest("projectActor", null);
  app.addHook("onRequest", async (request, reply) => {
    const user = await options.getSessionUser(request);
    if (!user) {
      failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
      return;
    }
    request.projectActor = user;
  });

  app.get("/projects", { schema: { tags: ["Projects"], summary: "List projects available to the authenticated user" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const permissions = permissionNames(actor);
    const mayReadOwn = permissions.has("projects.read.own");
    const mayReadAll = permissions.has("projects.read.all");
    if (!mayReadOwn && !mayReadAll) return failure(reply, 403, "FORBIDDEN", "You do not have permission to view projects");

    const query = z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(200).optional(),
      status: z.nativeEnum(ProjectStatus).optional(),
      county: z.string().trim().max(100).optional(),
      subCounty: z.string().trim().max(150).optional(),
      ward: z.string().trim().max(150).optional()
    }).parse(request.query);
    const where: Prisma.ProjectWhereInput = {
      ...(!mayReadAll ? { developerId: actor.id } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.county ? { county: { equals: query.county, mode: "insensitive" } } : {}),
      ...(query.subCounty ? { subCounty: { equals: query.subCounty, mode: "insensitive" } } : {}),
      ...(query.ward ? { ward: { equals: query.ward, mode: "insensitive" } } : {}),
      ...(query.search ? {
        OR: [
          { reference: { contains: query.search, mode: "insensitive" } },
          { name: { contains: query.search, mode: "insensitive" } }
        ]
      } : {})
    };
    const [projects, total] = await Promise.all([
      prisma.project.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true, reference: true, name: true, projectType: true, constructionType: true,
          status: true, constructionStatus: true, county: true, subCounty: true, ward: true,
          submittedAt: true, createdAt: true, updatedAt: true,
          developer: { select: { id: true, firstName: true, lastName: true, email: true } },
          _count: { select: { documents: true } },
          reviewRequests: {
            where: { status: ReviewRequestStatus.OPEN },
            select: { id: true, message: true, createdAt: true },
            orderBy: { createdAt: "desc" }
          }
        }
      }),
      prisma.project.count({ where })
    ]);
    return success(reply, {
      projects,
      pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) }
    });
  });

  app.post("/projects", { schema: { tags: ["Projects"], summary: "Create a draft project" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    if (!permissionNames(actor).has("projects.create")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to create projects");
    const body = createProjectSchema.parse(request.body);
    if (body.members.length && !permissionNames(actor).has("projects.members.manage")) {
      return failure(reply, 403, "FORBIDDEN", "You do not have permission to manage project members");
    }
    const startDate = body.estimatedStartDate ? new Date(`${body.estimatedStartDate}T00:00:00.000Z`) : null;
    const completionDate = body.estimatedCompletionDate ? new Date(`${body.estimatedCompletionDate}T00:00:00.000Z`) : null;
    if (startDate && completionDate && completionDate < startDate) {
      return failure(reply, 400, "INVALID_DATE_RANGE", "Estimated completion date must be on or after the start date");
    }
    const project = await prisma.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          reference: makeProjectReference(),
          name: body.name,
          description: body.description,
          projectType: body.projectType,
          constructionType: body.constructionType,
          intendedUse: body.intendedUse,
          developerId: actor.id,
          developerOrganization: body.developerOrganization,
          constructionStatus: body.constructionStatus,
          siteAddress: body.siteAddress,
          county: body.county,
          subCounty: body.subCounty,
          ward: body.ward,
          latitude: body.latitude ?? null,
          longitude: body.longitude ?? null,
          parcelNumber: body.parcelNumber,
          estimatedStartDate: startDate,
          estimatedCompletionDate: completionDate,
          numberOfFloors: body.numberOfFloors,
          createdBy: actor.id,
          updatedBy: actor.id
        },
        select: { id: true, reference: true }
      });
      if (body.latitude != null && body.longitude != null) {
        await tx.$executeRaw`UPDATE "projects" SET "location" = ST_SetSRID(ST_MakePoint(${body.longitude}, ${body.latitude}), 4326)::geography WHERE "id" = ${created.id}::uuid`;
      }
      if (body.members.length) {
        await tx.projectMember.createMany({
          data: body.members.map((member) => ({ ...member, projectId: created.id }))
        });
      }
      await addActivity(tx, created.id, actor.id, ProjectActivityType.PROJECT_CREATED, "Project draft created");
      return created;
    });
    await audit(request, actor.id, "PROJECT_CREATED", "project", project.id, "Developer created a project draft", { projectReference: project.reference });
    return success(reply, project, "Project draft created", 201);
  });

  app.get("/projects/:id", { schema: { tags: ["Projects"], summary: "Get project details" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const { id } = projectIdSchema.parse(request.params);
    const permissions = permissionNames(actor);
    const access = await prisma.project.findUnique({ where: { id }, select: { developerId: true } });
    if (!access || !canReadProject(actor.id, access.developerId, permissions)) {
      return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    }
    const project = await prisma.project.findUnique({ where: { id }, include: projectDetailInclude });
    if (!project) return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    return success(reply, serializeProject(project));
  });

  app.patch("/projects/:id", { schema: { tags: ["Projects"], summary: "Update an owned draft project" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const { id } = projectIdSchema.parse(request.params);
    const body = updateProjectSchema.parse(request.body);
    const permissions = permissionNames(actor);
    const existing = await prisma.project.findUnique({ where: { id } });
    if (!existing || !canUpdateProject(actor.id, existing.developerId, existing.status, permissions)) {
      return failure(reply, 404, "PROJECT_NOT_FOUND", "Editable draft project not found");
    }
    if (body.members !== undefined && !permissions.has("projects.members.manage")) {
      return failure(reply, 403, "FORBIDDEN", "You do not have permission to manage project members");
    }
    const changed = projectChanges(body);
    const latitude = body.latitude !== undefined ? body.latitude : existing.latitude;
    const longitude = body.longitude !== undefined ? body.longitude : existing.longitude;
    if ((latitude == null) !== (longitude == null)) {
      return failure(reply, 400, "INVALID_COORDINATES", "Latitude and longitude must be provided together");
    }
    const estimatedStart = changed.estimatedStartDate !== undefined ? changed.estimatedStartDate : existing.estimatedStartDate;
    const estimatedCompletion = changed.estimatedCompletionDate !== undefined ? changed.estimatedCompletionDate : existing.estimatedCompletionDate;
    if (estimatedStart && estimatedCompletion && estimatedCompletion < estimatedStart) {
      return failure(reply, 400, "INVALID_DATE_RANGE", "Estimated completion date must be on or after the start date");
    }
    const expectedUpdatedAt = new Date(body.expectedUpdatedAt);
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.project.updateMany({
        where: { id, developerId: actor.id, status: ProjectStatus.DRAFT, updatedAt: expectedUpdatedAt },
        data: { ...changed, latitude, longitude, updatedBy: actor.id }
      });
      if (result.count !== 1) return null;
      if (body.latitude !== undefined || body.longitude !== undefined) {
        if (latitude == null || longitude == null) {
          await tx.$executeRaw`UPDATE "projects" SET "location" = NULL WHERE "id" = ${id}::uuid`;
        } else {
          await tx.$executeRaw`UPDATE "projects" SET "location" = ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography WHERE "id" = ${id}::uuid`;
        }
      }
      if (body.members) {
        await tx.projectMember.deleteMany({ where: { projectId: id } });
        if (body.members.length) {
          await tx.projectMember.createMany({ data: body.members.map((member) => ({ ...member, projectId: id })) });
        }
      }
      await addActivity(tx, id, actor.id, ProjectActivityType.PROJECT_UPDATED, "Developer updated the project draft");
      return tx.project.findUnique({ where: { id }, select: { id: true, reference: true, updatedAt: true } });
    });
    if (!updated) return failure(reply, 409, "PROJECT_CHANGED", "The project changed since it was loaded. Refresh and try again.");
    await audit(request, actor.id, "PROJECT_UPDATED", "project", id, "Developer updated a project draft");
    return success(reply, updated, "Project draft saved");
  });

  app.post("/projects/:id/submit", { schema: { tags: ["Projects"], summary: "Submit a project for administrative review" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    if (!permissionNames(actor).has("projects.submit")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to submit projects");
    const { id } = projectIdSchema.parse(request.params);
    const project = await prisma.project.findUnique({ where: { id }, select: { developerId: true, status: true, reference: true } });
    if (!project || project.developerId !== actor.id) return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    if (!canTransitionProject(project.status, ProjectStatus.SUBMITTED)) {
      return failure(reply, 409, "INVALID_PROJECT_TRANSITION", "Only a draft can be submitted. Respond to open information requests to resubmit.");
    }
    const submittedAt = new Date();
    const changed = await prisma.$transaction(async (tx) => {
      const result = await tx.project.updateMany({
        where: { id, developerId: actor.id, status: ProjectStatus.DRAFT },
        data: { status: ProjectStatus.SUBMITTED, submittedAt, updatedBy: actor.id }
      });
      if (result.count !== 1) return false;
      await addActivity(tx, id, actor.id, ProjectActivityType.PROJECT_SUBMITTED, "Developer submitted the project for administrative review");
      return true;
    });
    if (!changed) return failure(reply, 409, "PROJECT_CHANGED", "The project status changed. Refresh and try again.");
    await audit(request, actor.id, "PROJECT_SUBMITTED", "project", id, "Developer submitted a project", { projectReference: project.reference });
    return success(reply, { id, status: ProjectStatus.SUBMITTED, submittedAt }, "Project submitted for administrative review");
  });

  app.post("/projects/:id/withdraw", { schema: { tags: ["Projects"], summary: "Withdraw a project with a recorded reason" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const { id } = projectIdSchema.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(5).max(2000) }).parse(request.body);
    const permissions = permissionNames(actor);
    if (!permissions.has("projects.withdraw")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to withdraw projects");
    const project = await prisma.project.findUnique({ where: { id }, select: { developerId: true, status: true, reference: true } });
    if (!project || (project.developerId !== actor.id && !permissions.has("projects.read.all"))) {
      return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    }
    if (!canTransitionProject(project.status, ProjectStatus.WITHDRAWN)) {
      return failure(reply, 409, "INVALID_PROJECT_TRANSITION", "This project cannot be withdrawn in its current status");
    }
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.project.updateMany({
        where: { id, status: project.status },
        data: { status: ProjectStatus.WITHDRAWN, updatedBy: actor.id }
      });
      if (result.count !== 1) return false;
      await tx.projectReviewRequest.updateMany({
        where: { projectId: id, status: ReviewRequestStatus.OPEN },
        data: { status: ReviewRequestStatus.CLOSED }
      });
      await addActivity(tx, id, actor.id, ProjectActivityType.PROJECT_WITHDRAWN, body.reason);
      return true;
    });
    if (!updated) return failure(reply, 409, "PROJECT_CHANGED", "The project status changed. Refresh and try again.");
    await audit(request, actor.id, "PROJECT_WITHDRAWN", "project", id, "Project withdrawn", { reason: body.reason, projectReference: project.reference });
    return success(reply, { id, status: ProjectStatus.WITHDRAWN }, "Project withdrawn");
  });

  app.post("/projects/:id/reviews/start", { schema: { tags: ["Project review"], summary: "Start administrative review of a submitted project" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    if (!permissionNames(actor).has("projects.review")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to review projects");
    const { id } = projectIdSchema.parse(request.params);
    const project = await prisma.project.findUnique({ where: { id }, select: { status: true, reference: true } });
    if (!project) return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    if (!canTransitionProject(project.status, ProjectStatus.UNDER_REVIEW)) {
      return failure(reply, 409, "INVALID_PROJECT_TRANSITION", "Only submitted or resubmitted projects can enter review");
    }
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.project.updateMany({
        where: { id, status: project.status },
        data: { status: ProjectStatus.UNDER_REVIEW, updatedBy: actor.id }
      });
      if (result.count !== 1) return false;
      await addActivity(tx, id, actor.id, ProjectActivityType.REVIEW_STARTED, "Officer started administrative review");
      return true;
    });
    if (!updated) return failure(reply, 409, "PROJECT_CHANGED", "The project status changed. Refresh and try again.");
    await audit(request, actor.id, "PROJECT_REVIEW_STARTED", "project", id, "Officer started administrative review", { projectReference: project.reference });
    return success(reply, { id, status: ProjectStatus.UNDER_REVIEW }, "Review started");
  });

  app.post("/projects/:id/reviews/observations", { schema: { tags: ["Project review"], summary: "Record an administrative review observation" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    if (!permissionNames(actor).has("projects.review")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to review projects");
    const { id } = projectIdSchema.parse(request.params);
    const body = z.object({ message: z.string().trim().min(5).max(4000) }).parse(request.body);
    const project = await prisma.project.findUnique({ where: { id }, select: { status: true } });
    if (!project) return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    if (project.status !== ProjectStatus.UNDER_REVIEW) return failure(reply, 409, "INVALID_PROJECT_TRANSITION", "Observations can only be added while a project is under review");
    const activity = await prisma.projectActivity.create({
      data: { projectId: id, actorUserId: actor.id, type: ProjectActivityType.REVIEW_OBSERVATION, message: body.message }
    });
    await audit(request, actor.id, "PROJECT_REVIEW_OBSERVATION", "project", id, "Officer recorded a review observation");
    return success(reply, { id: activity.id, createdAt: activity.createdAt }, "Observation recorded", 201);
  });

  app.post("/projects/:id/reviews/request-information", { schema: { tags: ["Project review"], summary: "Request additional information from the developer" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    if (!permissionNames(actor).has("projects.request_information")) {
      return failure(reply, 403, "FORBIDDEN", "You do not have permission to request project information");
    }
    const { id } = projectIdSchema.parse(request.params);
    const body = z.object({ message: z.string().trim().min(10).max(4000) }).parse(request.body);
    const project = await prisma.project.findUnique({ where: { id }, select: { status: true, reference: true } });
    if (!project) return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    if (project.status !== ProjectStatus.UNDER_REVIEW) {
      return failure(reply, 409, "INVALID_PROJECT_TRANSITION", "Information can only be requested while a project is under review");
    }
    const result = await prisma.$transaction(async (tx) => {
      const update = await tx.project.updateMany({
        where: { id, status: ProjectStatus.UNDER_REVIEW },
        data: { status: ProjectStatus.INFORMATION_REQUESTED, updatedBy: actor.id }
      });
      if (update.count !== 1) return null;
      const requestRecord = await tx.projectReviewRequest.create({
        data: { projectId: id, requestedBy: actor.id, message: body.message }
      });
      await addActivity(tx, id, actor.id, ProjectActivityType.INFORMATION_REQUESTED, body.message, { requestId: requestRecord.id });
      return requestRecord;
    });
    if (!result) return failure(reply, 409, "PROJECT_CHANGED", "The project status changed. Refresh and try again.");
    await audit(request, actor.id, "PROJECT_INFORMATION_REQUESTED", "project", id, "Officer requested additional project information", { requestId: result.id, projectReference: project.reference });
    return success(reply, { id: result.id, status: result.status, createdAt: result.createdAt }, "Information request recorded", 201);
  });

  app.post("/projects/:id/reviews/respond", { schema: { tags: ["Project review"], summary: "Respond to an open information request and resubmit" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    if (!permissionNames(actor).has("projects.read.own")) return failure(reply, 403, "FORBIDDEN", "Only a project developer may respond to information requests");
    const { id } = projectIdSchema.parse(request.params);
    const body = z.object({
      requestId: z.string().uuid(),
      response: z.string().trim().min(5).max(4000),
      expectedUpdatedAt: z.string().datetime(),
      changes: responseProjectChangesSchema.optional()
    }).strict().parse(request.body);
    if (body.changes && !permissionNames(actor).has("projects.update.own")) {
      return failure(reply, 403, "FORBIDDEN", "You do not have permission to update project details");
    }
    const project = await prisma.project.findUnique({ where: { id } });
    if (!project || project.developerId !== actor.id) return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    if (project.status !== ProjectStatus.INFORMATION_REQUESTED ||
        !canTransitionProject(project.status, ProjectStatus.RESUBMITTED)) {
      return failure(reply, 409, "INVALID_PROJECT_TRANSITION", "The project has no active information request");
    }
    const openRequest = await prisma.projectReviewRequest.findFirst({
      where: { id: body.requestId, projectId: id, status: ReviewRequestStatus.OPEN },
      select: { id: true }
    });
    if (!openRequest) return failure(reply, 409, "REQUEST_CLOSED", "This information request is no longer open");
    const changes = body.changes ?? {};
    const changed = projectChanges(changes);
    const latitude = changes.latitude !== undefined ? changes.latitude : project.latitude;
    const longitude = changes.longitude !== undefined ? changes.longitude : project.longitude;
    if ((latitude == null) !== (longitude == null)) {
      return failure(reply, 400, "INVALID_COORDINATES", "Latitude and longitude must be provided together");
    }
    const startDate = changed.estimatedStartDate !== undefined ? changed.estimatedStartDate : project.estimatedStartDate;
    const completionDate = changed.estimatedCompletionDate !== undefined ? changed.estimatedCompletionDate : project.estimatedCompletionDate;
    if (startDate && completionDate && completionDate < startDate) {
      return failure(reply, 400, "INVALID_DATE_RANGE", "Estimated completion date must be on or after the start date");
    }
    const expectedUpdatedAt = new Date(body.expectedUpdatedAt);
    let updated: boolean;
    try {
      updated = await prisma.$transaction(async (tx) => {
        const update = await tx.project.updateMany({
          where: { id, developerId: actor.id, status: ProjectStatus.INFORMATION_REQUESTED, updatedAt: expectedUpdatedAt },
          data: { ...changed, latitude, longitude, status: ProjectStatus.RESUBMITTED, updatedBy: actor.id }
        });
        if (update.count !== 1) return false;
        const requestUpdate = await tx.projectReviewRequest.updateMany({
          where: { id: body.requestId, projectId: id, status: ReviewRequestStatus.OPEN },
          data: { response: body.response, respondedBy: actor.id, respondedAt: new Date(), status: ReviewRequestStatus.RESPONDED }
        });
        if (requestUpdate.count !== 1) throw new Error("PROJECT_CONFLICT");
        if (changes.latitude !== undefined || changes.longitude !== undefined) {
          if (latitude == null || longitude == null) {
            await tx.$executeRaw`UPDATE "projects" SET "location" = NULL WHERE "id" = ${id}::uuid`;
          } else {
            await tx.$executeRaw`UPDATE "projects" SET "location" = ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography WHERE "id" = ${id}::uuid`;
          }
        }
        if (changes.members) {
          await tx.projectMember.deleteMany({ where: { projectId: id } });
          if (changes.members.length) {
            await tx.projectMember.createMany({ data: changes.members.map((member) => ({ ...member, projectId: id })) });
          }
        }
        await addActivity(tx, id, actor.id, ProjectActivityType.DEVELOPER_RESPONSE, body.response, { requestId: body.requestId });
        await addActivity(tx, id, actor.id, ProjectActivityType.PROJECT_RESUBMITTED, "Developer resubmitted the project for continued review");
        return true;
      });
    } catch (error) {
      if (error instanceof Error && error.message === "PROJECT_CONFLICT") {
        return failure(reply, 409, "REQUEST_CLOSED", "This information request was already answered or closed.");
      }
      throw error;
    }
    if (!updated) return failure(reply, 409, "PROJECT_CHANGED", "The project changed since it was loaded. Refresh and try again.");
    await audit(request, actor.id, "PROJECT_RESUBMITTED", "project", id, "Developer responded and resubmitted a project", { requestId: body.requestId });
    return success(reply, { id, status: ProjectStatus.RESUBMITTED }, "Response submitted for continued review");
  });

  app.get("/projects/:id/history", { schema: { tags: ["Projects"], summary: "Get project activity and review history" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const permissions = permissionNames(actor);
    if (!permissions.has("projects.read_history")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to view project history");
    const { id } = projectIdSchema.parse(request.params);
    const project = await prisma.project.findUnique({ where: { id }, select: { developerId: true } });
    if (!project || !canReadProject(actor.id, project.developerId, permissions)) return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    const [activities, requests] = await Promise.all([
      prisma.projectActivity.findMany({
        where: { projectId: id },
        orderBy: { createdAt: "desc" },
        include: { actor: { select: { id: true, firstName: true, lastName: true } } }
      }),
      prisma.projectReviewRequest.findMany({
        where: { projectId: id },
        orderBy: { createdAt: "desc" },
        include: {
          requester: { select: { id: true, firstName: true, lastName: true } },
          responder: { select: { id: true, firstName: true, lastName: true } }
        }
      })
    ]);
    return success(reply, { activities, informationRequests: requests });
  });

  async function readUpload(request: FastifyRequest): Promise<UploadReadResult> {
    let upload: { filename: string; mimeType: string; buffer: Buffer } | null = null;
    const fields: Record<string, string> = {};
    for await (const part of request.parts({ limits: { files: 1, fields: 10, fileSize: maxFileBytes } })) {
      if (part.type === "file") {
        upload = {
          filename: safeOriginalFilename(part.filename),
          mimeType: part.mimetype,
          buffer: await part.toBuffer()
        };
      } else {
        fields[part.fieldname] = String(part.value);
      }
    }
    if (!upload) return { ok: false, error: "A document file is required" };
    const metadata = uploadedPartSchema.safeParse(fields);
    if (!metadata.success) return { ok: false, error: metadata.error.issues[0]?.message || "Document details are invalid" };
    const detectedMimeType = detectDocumentMime(upload.filename, upload.mimeType, upload.buffer);
    if (!detectedMimeType) return { ok: false, error: "Only matching PDF, PNG, and JPEG documents are supported" };
    return { ok: true, upload: { ...upload, mimeType: detectedMimeType }, metadata: metadata.data };
  }

  async function accessibleDocument(projectId: string, documentId: string, actor: SessionUser, permissions: Set<string>) {
    const document = await prisma.projectDocument.findFirst({
      where: { id: documentId, projectId },
      include: { project: { select: { developerId: true } } }
    });
    if (!document || !canReadProject(actor.id, document.project.developerId, permissions)) return null;
    return document;
  }

  app.get("/projects/:id/documents", { schema: { tags: ["Project documents"], summary: "List project document metadata" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const permissions = permissionNames(actor);
    if (!permissions.has("projects.documents.read")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to read project documents");
    const { id } = projectIdSchema.parse(request.params);
    const project = await prisma.project.findUnique({ where: { id }, select: { developerId: true } });
    if (!project || !canReadProject(actor.id, project.developerId, permissions)) return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    const documents = await prisma.projectDocument.findMany({
      where: { projectId: id },
      orderBy: { uploadedAt: "desc" },
      include: {
        currentVersion: {
          select: { id: true, versionNumber: true, originalFilename: true, mimeType: true, fileSize: true, uploadedAt: true, status: true }
        }
      }
    });
    return success(reply, documents);
  });

  app.post("/projects/:id/documents", { schema: { tags: ["Project documents"], summary: "Upload a private project document" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const permissions = permissionNames(actor);
    if (!permissions.has("projects.documents.upload")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to upload project documents");
    const { id } = projectIdSchema.parse(request.params);
    const project = await prisma.project.findUnique({ where: { id }, select: { developerId: true, status: true } });
    if (!project || project.developerId !== actor.id) return failure(reply, 404, "PROJECT_NOT_FOUND", "Project not found");
    if (project.status !== ProjectStatus.DRAFT && project.status !== ProjectStatus.INFORMATION_REQUESTED) {
      return failure(reply, 409, "PROJECT_LOCKED", "Documents can only be added to a draft or an information-requested project");
    }
    const input = await readUpload(request);
    if (!input.ok) return failure(reply, 400, "INVALID_DOCUMENT", input.error);
    const key = makeStorageKey(id, input.upload.mimeType);
    await storage.put(key, input.upload.buffer, input.upload.mimeType);
    let document;
    try {
      document = await prisma.$transaction(async (tx) => {
        if (!(await lockWritableProject(tx, id))) throw new Error("PROJECT_LOCKED");
        const created = await tx.projectDocument.create({
          data: {
            projectId: id,
            documentType: input.metadata.documentType,
            documentName: input.metadata.documentName,
            description: input.metadata.description,
            uploadedBy: actor.id
          }
        });
        const version = await tx.projectDocumentVersion.create({
          data: {
            documentId: created.id,
            versionNumber: 1,
            storageKey: key,
            originalFilename: input.upload.filename,
            mimeType: input.upload.mimeType,
            fileSize: input.upload.buffer.length,
            uploadedBy: actor.id
          },
          select: { id: true, versionNumber: true, originalFilename: true, mimeType: true, fileSize: true, uploadedAt: true, status: true }
        });
        await tx.projectDocument.update({ where: { id: created.id }, data: { currentVersionId: version.id } });
        await addActivity(tx, id, actor.id, ProjectActivityType.DOCUMENT_UPLOADED, `Uploaded ${created.documentName}`, { documentId: created.id, versionNumber: 1 });
        return { ...created, currentVersion: version };
      });
    } catch (error) {
      try {
        await storage.delete(key);
      } catch (cleanupError) {
        request.log.error({ err: cleanupError }, "Could not remove an orphaned uploaded document");
      }
      if (error instanceof Error && error.message === "PROJECT_LOCKED") {
        return failure(reply, 409, "PROJECT_LOCKED", "Documents can only be added to a draft or an information-requested project");
      }
      throw error;
    }
    await audit(request, actor.id, "PROJECT_DOCUMENT_UPLOADED", "project_document", document.id, "Developer uploaded a project document", { projectId: id, versionNumber: 1 });
    return success(reply, document, "Document uploaded", 201);
  });

  app.get("/projects/:id/documents/:documentId", { schema: { tags: ["Project documents"], summary: "Get project document metadata" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const permissions = permissionNames(actor);
    if (!permissions.has("projects.documents.read")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to read project documents");
    const { id, documentId } = documentParamsSchema.parse(request.params);
    const document = await accessibleDocument(id, documentId, actor, permissions);
    if (!document) return failure(reply, 404, "DOCUMENT_NOT_FOUND", "Document not found");
    const result = await prisma.projectDocument.findUnique({
      where: { id: documentId },
      include: {
        currentVersion: { select: { id: true, versionNumber: true, originalFilename: true, mimeType: true, fileSize: true, uploadedAt: true, status: true } },
        versions: {
          orderBy: { versionNumber: "desc" },
          select: { id: true, versionNumber: true, originalFilename: true, mimeType: true, fileSize: true, uploadedAt: true, status: true }
        }
      }
    });
    if (!result) return failure(reply, 404, "DOCUMENT_NOT_FOUND", "Document not found");
    return success(reply, result);
  });

  app.get("/projects/:id/documents/:documentId/versions", { schema: { tags: ["Project documents"], summary: "List project document versions" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const permissions = permissionNames(actor);
    if (!permissions.has("projects.documents.read")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to read project documents");
    const { id, documentId } = documentParamsSchema.parse(request.params);
    const document = await accessibleDocument(id, documentId, actor, permissions);
    if (!document) return failure(reply, 404, "DOCUMENT_NOT_FOUND", "Document not found");
    const versions = await prisma.projectDocumentVersion.findMany({
      where: { documentId },
      orderBy: { versionNumber: "desc" },
      select: { id: true, versionNumber: true, originalFilename: true, mimeType: true, fileSize: true, uploadedAt: true, status: true, uploader: { select: { id: true, firstName: true, lastName: true } } }
    });
    return success(reply, versions);
  });

  app.post("/projects/:id/documents/:documentId/versions", { schema: { tags: ["Project documents"], summary: "Upload a new immutable document version" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const permissions = permissionNames(actor);
    if (!permissions.has("projects.documents.replace")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to replace project documents");
    const { id, documentId } = documentParamsSchema.parse(request.params);
    const document = await prisma.projectDocument.findFirst({
      where: { id: documentId, projectId: id },
      include: { project: { select: { developerId: true, status: true } } }
    });
    if (!document || document.project.developerId !== actor.id) return failure(reply, 404, "DOCUMENT_NOT_FOUND", "Document not found");
    if (document.project.status !== ProjectStatus.DRAFT && document.project.status !== ProjectStatus.INFORMATION_REQUESTED) {
      return failure(reply, 409, "PROJECT_LOCKED", "Documents can only be replaced on a draft or an information-requested project");
    }
    const input = await readUpload(request);
    if (!input.ok) return failure(reply, 400, "INVALID_DOCUMENT", input.error);
    const key = makeStorageKey(id, input.upload.mimeType);
    await storage.put(key, input.upload.buffer, input.upload.mimeType);
    let version;
    try {
      version = await prisma.$transaction(async (tx) => {
        if (!(await lockWritableProject(tx, id))) throw new Error("PROJECT_LOCKED");
        await tx.$queryRaw`SELECT "id" FROM "project_documents" WHERE "id" = ${documentId}::uuid FOR UPDATE`;
        const currentDocument = await tx.projectDocument.findUniqueOrThrow({
          where: { id: documentId },
          include: { versions: { orderBy: { versionNumber: "desc" }, take: 1, select: { versionNumber: true } } }
        });
        const nextVersion = (currentDocument.versions[0]?.versionNumber ?? 0) + 1;
        if (currentDocument.currentVersionId) {
          await tx.projectDocumentVersion.updateMany({
            where: { id: currentDocument.currentVersionId, status: "CURRENT" },
            data: { status: "SUPERSEDED" }
          });
        }
        const created = await tx.projectDocumentVersion.create({
          data: {
            documentId,
            versionNumber: nextVersion,
            storageKey: key,
            originalFilename: input.upload.filename,
            mimeType: input.upload.mimeType,
            fileSize: input.upload.buffer.length,
            uploadedBy: actor.id
          },
          select: { id: true, versionNumber: true, originalFilename: true, mimeType: true, fileSize: true, uploadedAt: true, status: true }
        });
        await tx.projectDocument.update({ where: { id: documentId }, data: { currentVersionId: created.id } });
        await addActivity(tx, id, actor.id, ProjectActivityType.DOCUMENT_REPLACED, `Uploaded version ${nextVersion} of ${document.documentName}`, { documentId, versionNumber: nextVersion });
        return created;
      });
    } catch (error) {
      try {
        await storage.delete(key);
      } catch (cleanupError) {
        request.log.error({ err: cleanupError }, "Could not remove an orphaned uploaded document version");
      }
      if (error instanceof Error && error.message === "PROJECT_LOCKED") {
        return failure(reply, 409, "PROJECT_LOCKED", "Documents can only be replaced on a draft or an information-requested project");
      }
      throw error;
    }
    await audit(request, actor.id, "PROJECT_DOCUMENT_REPLACED", "project_document", documentId, "Developer uploaded a new document version", { projectId: id, versionNumber: version.versionNumber });
    return success(reply, version, "Document version uploaded", 201);
  });

  app.get("/projects/:id/documents/:documentId/versions/:versionId/download", { schema: { tags: ["Project documents"], summary: "Download a private document version" } }, async (request, reply) => {
    const actor = actorOf(request);
    if (!actor) return failure(reply, 401, "UNAUTHENTICATED", "Authentication required");
    const permissions = permissionNames(actor);
    if (!permissions.has("projects.documents.download")) return failure(reply, 403, "FORBIDDEN", "You do not have permission to download project documents");
    const { id, documentId, versionId } = versionParamsSchema.parse(request.params);
    const version = await prisma.projectDocumentVersion.findFirst({
      where: { id: versionId, documentId, document: { projectId: id } },
      include: { document: { include: { project: { select: { developerId: true } } } } }
    });
    if (!version || !canReadProject(actor.id, version.document.project.developerId, permissions)) {
      return failure(reply, 404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found");
    }
    const content = await storage.get(version.storageKey);
    await prisma.$transaction(async (tx) => {
      await addActivity(tx, id, actor.id, ProjectActivityType.DOCUMENT_DOWNLOADED, `Downloaded ${version.document.documentName}`, { documentId, versionId });
    });
    await audit(request, actor.id, "PROJECT_DOCUMENT_DOWNLOADED", "project_document", documentId, "Authorized user downloaded a project document version", { projectId: id, versionNumber: version.versionNumber });
    const filename = encodeURIComponent(version.originalFilename).replace(/['()*]/g, (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    );
    return reply
      .header("Content-Type", version.mimeType)
      .header("Content-Length", content.length)
      .header("Content-Disposition", `attachment; filename*=UTF-8''${filename}`)
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .send(content);
  });
};

export default routes;
