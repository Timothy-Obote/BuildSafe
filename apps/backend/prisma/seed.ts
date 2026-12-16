import "dotenv/config";
import { PrismaClient, AccountStatus } from "@prisma/client";
import { hash } from "@node-rs/argon2";

const prisma = new PrismaClient();

const roles = ["SUPER_ADMIN","NCA_OFFICER","COUNTY_OFFICER","INSPECTION_SUPERVISOR","INSPECTOR","DEVELOPER","CONTRACTOR","PROFESSIONAL","PUBLIC_USER"];
const permissions = [
  "users.read","users.create","users.update","users.suspend",
  "projects.read","projects.create","projects.update","projects.verify",
  "projects.read.own","projects.read.all","projects.update.own","projects.update.assigned",
  "projects.submit","projects.withdraw","projects.review","projects.request_information",
  "projects.read_history","projects.documents.upload","projects.documents.read",
  "projects.documents.replace","projects.documents.download","projects.members.manage",
  "inspections.read","inspections.create","inspections.submit","inspections.review",
  "reports.read","reports.create","reports.review","audit.read","system.manage"
];

async function main() {
  await prisma.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS postgis');
  for (const name of roles) await prisma.role.upsert({ where: { name }, update: {}, create: { name } });
  for (const name of permissions) await prisma.permission.upsert({ where: { name }, update: {}, create: { name } });

  const superAdmin = await prisma.role.findUniqueOrThrow({ where: { name: "SUPER_ADMIN" } });
  await prisma.rolePermission.deleteMany({ where: { roleId: superAdmin.id } });
  const allPermissions = await prisma.permission.findMany();
  await prisma.rolePermission.createMany({
    data: allPermissions.map((permission) => ({ roleId: superAdmin.id, permissionId: permission.id })),
    skipDuplicates: true
  });

  const mappings: Record<string, string[]> = {
    NCA_OFFICER: ["users.read","projects.read","projects.read.all","projects.review","projects.request_information","projects.read_history","projects.documents.read","projects.documents.download","projects.verify","inspections.read","inspections.review","reports.read","reports.review","audit.read"],
    COUNTY_OFFICER: ["projects.read","projects.read.all","projects.review","projects.read_history","projects.documents.read","projects.documents.download","projects.verify","inspections.read","inspections.review","reports.read","reports.review"],
    INSPECTION_SUPERVISOR: ["inspections.read","inspections.create","inspections.review","projects.read"],
    INSPECTOR: ["inspections.read","inspections.submit","projects.read"],
    DEVELOPER: ["projects.read","projects.read.own","projects.create","projects.update","projects.update.own","projects.submit","projects.withdraw","projects.read_history","projects.documents.upload","projects.documents.read","projects.documents.replace","projects.documents.download","projects.members.manage","inspections.read","reports.create"],
    CONTRACTOR: ["projects.read","inspections.read","reports.create"],
    PROFESSIONAL: ["projects.read","inspections.read","reports.create"],
    PUBLIC_USER: ["reports.create","reports.read"]
  };
  for (const [roleName, permissionNames] of Object.entries(mappings)) {
    const role = await prisma.role.findUniqueOrThrow({ where: { name: roleName } });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    const rolePermissions = await prisma.permission.findMany({ where: { name: { in: permissionNames } } });
    await prisma.rolePermission.createMany({
      data: rolePermissions.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
      skipDuplicates: true
    });
  }

  const bootstrapEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
  const bootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  if (bootstrapEmail && bootstrapPassword) {
    const user = await prisma.user.upsert({
      where: { email: bootstrapEmail.toLowerCase() },
      update: {},
      create: {
        email: bootstrapEmail.toLowerCase(),
        passwordHash: await hash(bootstrapPassword),
        firstName: "System",
        lastName: "Administrator",
        accountStatus: AccountStatus.ACTIVE
      }
    });
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: superAdmin.id } },
      update: {},
      create: { userId: user.id, roleId: superAdmin.id }
    });
  }
}

main().finally(() => prisma.$disconnect());
