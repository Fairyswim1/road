import { createRemoteJWKSet, jwtVerify } from "jose";
import { digest, duration, fresh, json, sessionCookie, sessionKey, teacher, validPost } from "@/lib/teacher";
import { db } from "@/db/raw";

const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const clientId = process.env.GOOGLE_CLIENT_ID;
const unavailable = () => json({error:"수업 저장소에 연결할 수 없습니다. 잠시 후 다시 시도하세요."},503);

export async function GET(req:Request) {
  try {
    if (!clientId || !process.env.DATABASE_URL)
      return json({error:"사이트 관리자가 Google 로그인과 수업 데이터베이스를 먼저 연결해야 합니다."},503);
    const user = await teacher(req);
    if (!user) return json({clientId});
    const sql = await db();
    const lessons = await sql`SELECT id,hidden, state::json->>'title' AS title,
      state::json->>'phase' AS phase, state::json->>'competition' AS competition,
      json_array_length(state::json->'teams') AS participants,
      coalesce(json_array_length(state::json->'ar'->'targets'),0) AS targets
      FROM games WHERE owner_id=${user.subject} ORDER BY created_at DESC`;
    return json({email:user.email,lessons});
  } catch { return unavailable(); }
}
export async function POST(req:Request) {
  if (!validPost(req)) return json({error:"요청 출처를 확인해주세요."},403);
  try {
    const b = await req.json();
    const sql = await db();
    const key = sessionKey(req);
    if (b.action==="logout") {
      if(key) await sql`DELETE FROM teacher_sessions WHERE hash=${key}`;
      return json({ok:true},200,sessionCookie(""));
    }
    if (b.action==="login" && clientId && typeof b.credential==="string") {
      const result = await jwtVerify(b.credential,keys,{
        algorithms:["RS256"],audience:clientId,issuer:["https://accounts.google.com","accounts.google.com"],
        requiredClaims:["sub","exp","iat","email"]
      }).catch(()=>null);
      const p = result?.payload;
      if (!p?.sub || p.email_verified!==true || typeof p.email!=="string" || (p.azp && p.azp!==clientId))
        return json({error:"Google 계정을 확인할 수 없습니다. 다시 로그인해주세요."},401);
      const token = fresh()+fresh();
      await sql`DELETE FROM teacher_sessions WHERE expires<=${Date.now()} OR hash=${key}`;
      await sql`INSERT INTO teacher_sessions (hash,subject,email,expires)
        VALUES (${digest(token)},${p.sub},${p.email},${Date.now()+duration*1000})`;
      return json({ok:true},200,sessionCookie(token));
    }
    const user = await teacher(req);
    if (!user) return json({error:"교사 로그인이 필요합니다."},401);
    if (b.action==="hide" || b.action==="restore") {
      const changed = await sql`UPDATE games SET hidden=${b.action==="hide"}
        WHERE id=${b.id} AND owner_id=${user.subject}`;
      if (changed.count) return json({ok:true});
    }
    return json({error:"요청을 확인해주세요."},400);
  } catch { return unavailable(); }
}
