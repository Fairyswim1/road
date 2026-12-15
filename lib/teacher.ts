import { createHash, randomBytes } from "node:crypto";
import { db } from "@/db/raw";

export const digest = (value:string) => createHash("sha256").update(value).digest("hex");
export const fresh = () => randomBytes(16).toString("hex");
const secure = process.env.NODE_ENV === "production";
const name = secure ? "__Host-road" : "road";
export function sessionKey(req:Request) {
  const cookie = req.headers.get("cookie")?.split(/;\s*/).find(c=>c.startsWith(name+"="));
  return cookie ? digest(cookie.slice(name.length+1)) : null;
}
export const duration = 14 * 86400;
export const sessionCookie = (token:string) =>
  `${name}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${token?duration:0}${secure?"; Secure":""}`;

export async function teacher(req:Request) {
  const key = sessionKey(req);
  if (!key) return null;
  const sql = await db();
  const [user] = await sql<{subject:string,email:string}[]>`
    SELECT subject,email FROM teacher_sessions WHERE hash=${key} AND expires>${Date.now()}`;
  return user ?? null;
}
export async function owns(req:Request, owner:string) {
  return req.headers.get("authorization")==="Bearer teacher" && !!owner && (await teacher(req))?.subject===owner;
}
// Next can build req.url from its internal listener instead of the browser's host.
export function sameOrigin(req:Request) {
  const url=new URL(req.url);
  const host=req.headers.get("host") || url.host;
  const proto=process.env.VERCEL==="1" ? "https:" : url.protocol;
  return req.headers.get("origin")===proto+"//"+host;
}
export function validPost(req:Request) {
  return sameOrigin(req) &&
    req.headers.get("content-type")?.split(";")[0]==="application/json";
}
export function json(data:unknown,status=200,cookie?:string) {
  return Response.json(data,{status,headers:{"Cache-Control":"private, no-store",...(cookie?{"Set-Cookie":cookie}:{})}});
}
