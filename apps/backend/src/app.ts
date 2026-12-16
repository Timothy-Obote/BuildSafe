import Fastify, { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { PrismaClient } from "@prisma/client";
import { hash, verify } from "@node-rs/argon2";
import multipart from "@fastify/multipart";
import crypto from "node:crypto";
import { z } from "zod";
import dotenv from "dotenv";
import projectRoutes from "./modules/projects/routes";
import { createPrivateDocumentStorage } from "./modules/projects/storage";

dotenv.config();

const prisma = new PrismaClient();
const cookieName = process.env.SESSION_COOKIE_NAME || "buildsafe_session";
const sessionHours = Number(process.env.SESSION_TTL_HOURS || 24);

const ok = (reply: FastifyReply, data: unknown, message = "Request completed successfully", status = 200) =>
  reply.code(status).send({ success: true, message, data });

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

async function audit(request: FastifyRequest, actorUserId: string | null, action: string, entityType: string, entityId: string | null, description: string, metadata: object = {}) {
  await prisma.auditLog.create({
    data: {
      actorUserId,
      action,
      entityType,
      entityId,
      description,
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"]?.toString(),
      metadata
    }
  });
}

async function createSession(request: FastifyRequest, reply: FastifyReply, userId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionHours * 60 * 60 * 1000);
  await prisma.session.create({ data: { userId, sessionTokenHash: sha256(token), expiresAt } });
  reply.setCookie(cookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt
  });
}

async function getSessionUser(request: FastifyRequest) {
  const token = request.cookies[cookieName];
  if (!token) return null;
  const session = await prisma.session.findFirst({
    where: { sessionTokenHash: sha256(token), revokedAt: null, expiresAt: { gt: new Date() } },
    include: { user: { include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } } } }
  });
  if (!session || session.user.accountStatus !== "ACTIVE") return null;
  await prisma.session.update({ where: { id: session.id }, data: { lastActivityAt: new Date() } });
  return session.user;
}

function permissionNames(user: NonNullable<Awaited<ReturnType<typeof getSessionUser>>>) {
  return new Set(user.roles.flatMap((userRole) => userRole.role.permissions.map((rolePermission) => rolePermission.permission.name)));
}

function roleNames(user: NonNullable<Awaited<ReturnType<typeof getSessionUser>>>) {
  return new Set(user.roles.map((userRole) => userRole.role.name));
}

export type SessionUser = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;
export type AuditLogger = typeof audit;

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: true });
  const maxFileSizeMb = Number(process.env.DOCUMENT_MAX_FILE_SIZE_MB || 10);
  if (!Number.isFinite(maxFileSizeMb) || maxFileSizeMb < 1 || maxFileSizeMb > 50) {
    throw new Error("DOCUMENT_MAX_FILE_SIZE_MB must be between 1 and 50");
  }
  const maxFileBytes = maxFileSizeMb * 1024 * 1024;
  const documentStorage = createPrivateDocumentStorage();
  await app.register(cors, { origin: [process.env.FRONTEND_ORIGIN || "http://localhost:5173"], credentials: true });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: maxFileBytes, files: 1, fields: 10 } });
  await app.register(rateLimit, { max: 100, timeWindow: "1 minute" });
  await app.register(swagger, { openapi: { info: { title: "BuildSafe API", version: "1.0.0" } } });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  app.addHook("preHandler", async (request, reply) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      if (process.env.NODE_ENV === "production") {
        const origin = request.headers.origin;
        const csrfHeader = request.headers["x-buildsafe-csrf"];
        if (origin && origin !== (process.env.FRONTEND_ORIGIN || "http://localhost:5173")) {
          return reply.code(403).send({ success: false, error: { code: "CSRF_REJECTED", message: "Request origin is not allowed" } });
        }
        if (csrfHeader !== "1") {
          return reply.code(403).send({ success: false, error: { code: "CSRF_REJECTED", message: "CSRF validation failed" } });
        }
      }
    }
  });

  app.setErrorHandler((error, request, reply) => {
    app.log.error({ err: error, url: request.url });
    if (error instanceof z.ZodError) {
      return reply.code(400).send({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
        }
      });
    }
    if (error instanceof Error && error.message === "PROJECT_CONFLICT") {
      return reply.code(409).send({ success: false, error: { code: "PROJECT_CHANGED", message: "The project changed. Refresh and try again." } });
    }
    const statusCode = typeof error === "object" && error !== null && "statusCode" in error
      ? Number((error as { statusCode?: number }).statusCode)
      : 500;
    reply.code(statusCode && statusCode < 500 ? statusCode : 500).send({
      success: false,
      error: { code: statusCode ? "REQUEST_ERROR" : "INTERNAL_ERROR", message: statusCode ? (error instanceof Error ? error.message : "The request could not be completed") : "An unexpected error occurred" }
    });
  });

  app.get("/health", async () => ({ success: true, message: "BuildSafe is operational", data: { status: "ok", timestamp: new Date().toISOString() } }));

  app.post("/api/v1/auth/register", async (request, reply) => {
    const schema = z.object({
      email: z.string().email().max(255),
      password: z.string().min(12).max(128),
      firstName: z.string().min(1).max(100),
      lastName: z.string().min(1).max(100),
      phoneNumber: z.string().max(30).optional(),
      accountType: z.enum(["DEVELOPER", "CONTRACTOR", "PROFESSIONAL", "PUBLIC_USER"]).default("PUBLIC_USER")
    });
    const body = schema.parse(request.body);
    const existing = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (existing) return reply.code(409).send({ success: false, error: { code: "EMAIL_EXISTS", message: "An account could not be created with those details" } });
    const role = await prisma.role.findUniqueOrThrow({ where: { name: body.accountType } });
    const user = await prisma.user.create({
      data: {
        email: body.email.toLowerCase(),
        passwordHash: await hash(body.password),
        firstName: body.firstName,
        lastName: body.lastName,
        phoneNumber: body.phoneNumber,
        accountStatus: "ACTIVE",
        emailVerifiedAt: new Date(),
        roles: { create: { roleId: role.id } }
      }
    });
    await audit(request, user.id, "USER_REGISTERED", "user", user.id, "User registered a permitted account");
    await createSession(request, reply, user.id);
    return ok(reply, { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName }, "Registration completed", 201);
  });

  app.post("/api/v1/auth/login", { config: { rateLimit: { max: 5, timeWindow: "15 minute" } } }, async (request, reply) => {
    const schema = z.object({ email: z.string().email(), password: z.string().min(1).max(128) });
    const body = schema.parse(request.body);
    const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() }, include: { roles: { include: { role: true } } } });
    if (!user || !(await verify(user.passwordHash, body.password)) || user.accountStatus !== "ACTIVE") {
      await audit(request, user?.id || null, "LOGIN_FAILED", "user", user?.id || null, "Authentication failed");
      return reply.code(401).send({ success: false, error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } });
    }
    await prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await createSession(request, reply, user.id);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await audit(request, user.id, "LOGIN_SUCCESS", "user", user.id, "User authenticated successfully");
    return ok(reply, { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName });
  });

  app.post("/api/v1/auth/logout", async (request, reply) => {
    const token = request.cookies[cookieName];
    const user = await getSessionUser(request);
    if (token) await prisma.session.updateMany({ where: { sessionTokenHash: sha256(token) }, data: { revokedAt: new Date() } });
    reply.clearCookie(cookieName, { path: "/" });
    if (user) await audit(request, user.id, "LOGOUT", "user", user.id, "User logged out");
    return ok(reply, null, "Logged out");
  });

  app.get("/api/v1/auth/me", async (request, reply) => {
    const user = await getSessionUser(request);
    if (!user) return reply.code(401).send({ success: false, error: { code: "UNAUTHENTICATED", message: "Authentication required" } });
    return ok(reply, {
      id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName,
      phoneNumber: user.phoneNumber, accountStatus: user.accountStatus,
      roles: roleNames(user), permissions: Array.from(permissionNames(user))
    });
  });

  app.post("/api/v1/auth/forgot-password", async (request, reply) => {
    const body = z.object({ email: z.string().email() }).parse(request.body);
    const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (user) {
      const token = crypto.randomBytes(32).toString("base64url");
      await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60 * 1000) } });
      app.log.info({ resetToken: process.env.PASSWORD_RESET_ADAPTER === "dev" ? token : "[delivery adapter not configured]" }, "Password reset requested");
      await audit(request, user.id, "PASSWORD_RESET_REQUESTED", "user", user.id, "Password reset requested");
    }
    return ok(reply, null, "If the account exists, password reset instructions have been prepared");
  });

  app.post("/api/v1/auth/reset-password", async (request, reply) => {
    const body = z.object({ token: z.string().min(20), password: z.string().min(12).max(128) }).parse(request.body);
    const reset = await prisma.passwordResetToken.findFirst({ where: { tokenHash: sha256(body.token), usedAt: null, expiresAt: { gt: new Date() } } });
    if (!reset) return reply.code(400).send({ success: false, error: { code: "RESET_TOKEN_INVALID", message: "Reset token is invalid or expired" } });
    await prisma.$transaction([
      prisma.user.update({ where: { id: reset.userId }, data: { passwordHash: await hash(body.password) } }),
      prisma.passwordResetToken.update({ where: { id: reset.id }, data: { usedAt: new Date() } }),
      prisma.session.updateMany({ where: { userId: reset.userId, revokedAt: null }, data: { revokedAt: new Date() } })
    ]);
    await audit(request, reset.userId, "PASSWORD_CHANGED", "user", reset.userId, "Password changed through reset flow");
    return ok(reply, null, "Password reset completed");
  });

  app.addHook("onRequest", async (request, reply) => {
    if (request.url.startsWith("/api/v1/users") || request.url.startsWith("/api/v1/audit-logs") || request.url.startsWith("/api/v1/roles")) {
      const user = await getSessionUser(request);
      if (!user) return reply.code(401).send({ success: false, error: { code: "UNAUTHENTICATED", message: "Authentication required" } });
      (request as FastifyRequest & { authUser?: typeof user }).authUser = user;
    }
  });

  app.get("/api/v1/roles", async (request, reply) => {
    const user = (request as FastifyRequest & { authUser: Awaited<ReturnType<typeof getSessionUser>> }).authUser;
    if (!permissionNames(user!).has("system.manage") && !permissionNames(user!).has("users.read")) {
      await audit(request, user!.id, "ACCESS_DENIED", "role", null, "Unauthorised role listing attempt");
      return reply.code(403).send({ success: false, error: { code: "FORBIDDEN", message: "You do not have permission to perform this action" } });
    }
    const roles = await prisma.role.findMany({ include: { permissions: { include: { permission: true } } }, orderBy: { name: "asc" } });
    return ok(reply, roles.map((role) => ({ id: role.id, name: role.name, description: role.description, permissions: role.permissions.map((item) => item.permission.name) })));
  });

  app.get("/api/v1/users", async (request, reply) => {
    const user = (request as FastifyRequest & { authUser: Awaited<ReturnType<typeof getSessionUser>> }).authUser;
    if (!permissionNames(user!).has("users.read")) return reply.code(403).send({ success: false, error: { code: "FORBIDDEN", message: "You do not have permission to view users" } });
    const query = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), search: z.string().optional(), role: z.string().optional() }).parse(request.query);
    const where = {
      ...(query.search ? { OR: [{ email: { contains: query.search, mode: "insensitive" as const } }, { firstName: { contains: query.search, mode: "insensitive" as const } }, { lastName: { contains: query.search, mode: "insensitive" as const } }] } : {}),
      ...(query.role ? { roles: { some: { role: { name: query.role } } } } : {})
    };
    const [users, total] = await Promise.all([
      prisma.user.findMany({ where, skip: (query.page - 1) * query.limit, take: query.limit, include: { roles: { include: { role: true } } }, orderBy: { createdAt: "desc" } }),
      prisma.user.count({ where })
    ]);
    return ok(reply, { users: users.map((item) => ({ id: item.id, email: item.email, firstName: item.firstName, lastName: item.lastName, phoneNumber: item.phoneNumber, accountStatus: item.accountStatus, lastLoginAt: item.lastLoginAt, createdAt: item.createdAt, roles: item.roles.map((userRole) => userRole.role.name) })), pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } });
  });

  app.post("/api/v1/users", async (request, reply) => {
    const actor = (request as FastifyRequest & { authUser: NonNullable<Awaited<ReturnType<typeof getSessionUser>>> }).authUser;
    if (!permissionNames(actor).has("users.create")) return reply.code(403).send({ success: false, error: { code: "FORBIDDEN", message: "You do not have permission to create users" } });
    const body = z.object({ email: z.string().email(), password: z.string().min(12).max(128), firstName: z.string().min(1).max(100), lastName: z.string().min(1).max(100), phoneNumber: z.string().optional(), roleNames: z.array(z.enum(["SUPER_ADMIN","NCA_OFFICER","COUNTY_OFFICER","INSPECTION_SUPERVISOR","INSPECTOR","DEVELOPER","CONTRACTOR","PROFESSIONAL","PUBLIC_USER"])).min(1), accountStatus: z.enum(["PENDING","ACTIVE","SUSPENDED","DEACTIVATED"]).default("ACTIVE") }).parse(request.body);
    if (body.roleNames.includes("SUPER_ADMIN") && !roleNames(actor).has("SUPER_ADMIN")) return reply.code(403).send({ success: false, error: { code: "FORBIDDEN", message: "Only super administrators can assign this role" } });
    const roles = await prisma.role.findMany({ where: { name: { in: body.roleNames } } });
    const created = await prisma.user.create({ data: { email: body.email.toLowerCase(), passwordHash: await hash(body.password), firstName: body.firstName, lastName: body.lastName, phoneNumber: body.phoneNumber, accountStatus: body.accountStatus, roles: { create: roles.map((role) => ({ roleId: role.id })) } } });
    await audit(request, actor.id, "USER_CREATED", "user", created.id, "Administrator created a user");
    return ok(reply, { id: created.id, email: created.email }, "User created", 201);
  });

  app.get("/api/v1/users/:id", async (request, reply) => {
    const actor = (request as FastifyRequest & { authUser: NonNullable<Awaited<ReturnType<typeof getSessionUser>>> }).authUser;
    if (!permissionNames(actor).has("users.read")) return reply.code(403).send({ success: false, error: { code: "FORBIDDEN", message: "You do not have permission to view users" } });
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const user = await prisma.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
    if (!user) return reply.code(404).send({ success: false, error: { code: "USER_NOT_FOUND", message: "User not found" } });
    return ok(reply, { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, phoneNumber: user.phoneNumber, accountStatus: user.accountStatus, lastLoginAt: user.lastLoginAt, createdAt: user.createdAt, roles: user.roles.map((item) => item.role.name) });
  });

  app.patch("/api/v1/users/:id", async (request, reply) => {
    const actor = (request as FastifyRequest & { authUser: NonNullable<Awaited<ReturnType<typeof getSessionUser>>> }).authUser;
    if (!permissionNames(actor).has("users.update") && !permissionNames(actor).has("users.suspend")) return reply.code(403).send({ success: false, error: { code: "FORBIDDEN", message: "You do not have permission to update users" } });
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z.object({ firstName: z.string().min(1).max(100).optional(), lastName: z.string().min(1).max(100).optional(), phoneNumber: z.string().max(30).nullable().optional(), accountStatus: z.enum(["PENDING","ACTIVE","SUSPENDED","DEACTIVATED"]).optional() }).parse(request.body);
    if (body.accountStatus && body.accountStatus !== "ACTIVE" && !permissionNames(actor).has("users.suspend")) return reply.code(403).send({ success: false, error: { code: "FORBIDDEN", message: "You do not have permission to suspend accounts" } });
    const target = await prisma.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
    if (!target) return reply.code(404).send({ success: false, error: { code: "USER_NOT_FOUND", message: "User not found" } });
    if (body.accountStatus && body.accountStatus !== "ACTIVE" && target.roles.some((item) => item.role.name === "SUPER_ADMIN")) {
      const activeAdmins = await prisma.user.count({ where: { accountStatus: "ACTIVE", roles: { some: { role: { name: "SUPER_ADMIN" } } } } });
      if (activeAdmins <= 1) return reply.code(409).send({ success: false, error: { code: "FINAL_SUPER_ADMIN", message: "The final active super administrator cannot be suspended or deactivated" } });
    }
    const updated = await prisma.user.update({ where: { id }, data: body });
    await audit(request, actor.id, "USER_UPDATED", "user", id, "Administrator updated a user", { changes: Object.keys(body) });
    return ok(reply, { id: updated.id, accountStatus: updated.accountStatus });
  });

  app.put("/api/v1/users/:id/roles", async (request, reply) => {
    const actor = (request as FastifyRequest & { authUser: NonNullable<Awaited<ReturnType<typeof getSessionUser>>> }).authUser;
    if (!permissionNames(actor).has("users.update") || !roleNames(actor).has("SUPER_ADMIN")) return reply.code(403).send({ success: false, error: { code: "FORBIDDEN", message: "Only super administrators can manage roles" } });
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z.object({ roleNames: z.array(z.enum(["SUPER_ADMIN","NCA_OFFICER","COUNTY_OFFICER","INSPECTION_SUPERVISOR","INSPECTOR","DEVELOPER","CONTRACTOR","PROFESSIONAL","PUBLIC_USER"])).min(1) }).parse(request.body);
    const target = await prisma.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
    if (!target) return reply.code(404).send({ success: false, error: { code: "USER_NOT_FOUND", message: "User not found" } });
    if (target.roles.some((item) => item.role.name === "SUPER_ADMIN") && !body.roleNames.includes("SUPER_ADMIN")) {
      const activeAdmins = await prisma.user.count({ where: { accountStatus: "ACTIVE", roles: { some: { role: { name: "SUPER_ADMIN" } } } } });
      if (activeAdmins <= 1) return reply.code(409).send({ success: false, error: { code: "FINAL_SUPER_ADMIN", message: "The final active super administrator cannot lose the super administrator role" } });
    }
    const roles = await prisma.role.findMany({ where: { name: { in: body.roleNames } } });
    await prisma.$transaction([prisma.userRole.deleteMany({ where: { userId: id } }), ...roles.map((role) => prisma.userRole.create({ data: { userId: id, roleId: role.id } }))]);
    await audit(request, actor.id, "USER_ROLES_CHANGED", "user", id, "Administrator changed user roles", { roleNames: body.roleNames });
    return ok(reply, { id, roles: body.roleNames }, "User roles updated");
  });

  app.get("/api/v1/audit-logs", async (request, reply) => {
    const actor = (request as FastifyRequest & { authUser: NonNullable<Awaited<ReturnType<typeof getSessionUser>>> }).authUser;
    if (!permissionNames(actor).has("audit.read")) return reply.code(403).send({ success: false, error: { code: "FORBIDDEN", message: "You do not have permission to view audit logs" } });
    const query = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) }).parse(request.query);
    const [logs, total] = await Promise.all([prisma.auditLog.findMany({ skip: (query.page - 1) * query.limit, take: query.limit, orderBy: { createdAt: "desc" } }), prisma.auditLog.count()]);
    return ok(reply, { logs, pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } });
  });

  await app.register(projectRoutes, {
    prefix: "/api/v1",
    prisma,
    getSessionUser,
    permissionNames,
    audit,
    storage: documentStorage,
    maxFileBytes
  });

  return app;
}
