import { describe, expect, it } from "vitest";
import { buildApp } from "./app";

describe("BuildSafe API", () => {
  it("reports application health", async () => {
    const app = await buildApp();
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ success: true, data: { status: "ok" } });
    await app.close();
  });

  it("rejects unauthenticated user listing", async () => {
    const app = await buildApp();
    const response = await app.inject({ method: "GET", url: "/api/v1/users" });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("UNAUTHENTICATED");
    await app.close();
  });

  it("rejects unauthenticated project listing", async () => {
    const app = await buildApp();
    const response = await app.inject({ method: "GET", url: "/api/v1/projects" });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("UNAUTHENTICATED");
    await app.close();
  });
});
