import { db } from "./raw";

type Metadata = { httpMetadata?: {contentType:string}, customMetadata?: {arFormat:string} };
export const env = { BUCKET: {
  async get(key:string) {
    const sql = await db();
    const [row] = await sql`SELECT bytes,content_type,format FROM assets WHERE key=${key}`;
    if (!row) return null;
    const body = new Uint8Array(row.bytes).buffer;
    return {
      body, arrayBuffer: async () => body, json: async <T>() => JSON.parse(new TextDecoder().decode(body)) as T,
      httpMetadata: {contentType: row.content_type}, customMetadata: {arFormat: row.format},
    };
  },
  async put(key:string, data:ArrayBuffer|string, meta?:Metadata) {
    const sql = await db();
    const bytes = typeof data === "string" ? Buffer.from(data,"utf8") : Buffer.from(data);
    await sql`INSERT INTO assets (key,bytes,content_type,format)
      VALUES (${key},${bytes},${meta?.httpMetadata?.contentType ?? null},${meta?.customMetadata?.arFormat ?? null})
      ON CONFLICT (key) DO NOTHING`;
  },
  async delete(keys:string|string[]) {
    const sql = await db();
    await sql`DELETE FROM assets WHERE key IN ${sql(Array.isArray(keys)?keys:[keys])}`;
  }
}};
