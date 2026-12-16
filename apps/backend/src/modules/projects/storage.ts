import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

export interface PrivateDocumentStorage {
  put(key: string, content: Buffer, mimeType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

function localStorage(rootPath: string): PrivateDocumentStorage {
  const root = path.resolve(rootPath);
  const resolveKey = (key: string) => {
    if (!/^[0-9a-f-]+\/[0-9a-f-]+\.(pdf|png|jpg)$/.test(key)) {
      throw new Error("Invalid private document storage key");
    }
    const target = path.resolve(root, ...key.split("/"));
    if (!target.startsWith(`${root}${path.sep}`)) {
      throw new Error("Invalid private document storage key");
    }
    return target;
  };

  return {
    async put(key, content) {
      const target = resolveKey(key);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content, { flag: "wx" });
    },
    async get(key) {
      return readFile(resolveKey(key));
    },
    async delete(key) {
      try {
        await unlink(resolveKey(key));
      } catch (error) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") {
          throw error;
        }
      }
    }
  };
}

function supabaseStorage(url: string, serviceRoleKey: string, bucket: string): PrivateDocumentStorage {
  const endpoint = (key: string) => {
    const encodedKey = key.split("/").map(encodeURIComponent).join("/");
    return new URL(`/storage/v1/object/${encodeURIComponent(bucket)}/${encodedKey}`, url);
  };
  const headers = () => ({
    Authorization: `Bearer ${serviceRoleKey}`,
    apikey: serviceRoleKey
  });

  return {
    async put(key, content, mimeType) {
      const response = await fetch(endpoint(key), {
        method: "POST",
        headers: { ...headers(), "Content-Type": mimeType, "x-upsert": "false" },
        body: new Uint8Array(content)
      });
      if (!response.ok) throw new Error("Private object storage upload failed");
    },
    async get(key) {
      const response = await fetch(endpoint(key), { headers: headers() });
      if (!response.ok) throw new Error("Private object storage download failed");
      return Buffer.from(await response.arrayBuffer());
    },
    async delete(key) {
      const response = await fetch(endpoint(key), { method: "DELETE", headers: headers() });
      if (!response.ok) throw new Error("Private object storage cleanup failed");
    }
  };
}

export function createPrivateDocumentStorage(): PrivateDocumentStorage {
  const provider = process.env.DOCUMENT_STORAGE_PROVIDER || "local";
  if (provider === "local") {
    return localStorage(process.env.DOCUMENT_STORAGE_PATH || "private-documents");
  }
  if (provider === "supabase") {
    const url = process.env.SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || "buildsafe-documents";
    if (!url || !serviceRoleKey) {
      throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for Supabase document storage");
    }
    return supabaseStorage(url, serviceRoleKey, bucket);
  }
  throw new Error(`Unsupported document storage provider: ${provider}`);
}
