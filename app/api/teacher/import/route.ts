import { db } from "@/db/raw";
import { env } from "@/db/assets";
import { digest, fresh, json, teacher, validPost } from "@/lib/teacher";
import type { Game } from "@/lib/game";

export const maxDuration = 60;
const source = "https://formula-road-outdoor.mathhyunjin22.chatgpt.site";
const batchSize = 4;

export async function POST(req:Request) {
  if (!validPost(req)) return json({error:"잘못된 요청입니다."},403);
  try {
    const user = await teacher(req);
    if (!user) return json({error:"다시 로그인해주세요."},401);
    const {id,token,pin,revision} = await req.json();
    if (!/^[a-f0-9]{32}$/.test(id) || !/^(?:[a-f0-9]{32}){1,2}$/.test(token) || !/^\d{6}$/.test(pin))
      return json({error:"기존 관리자 링크와 새 PIN을 확인하세요."},400);
    const load = (path:string) => fetch(source+path,{
      headers:{Authorization:"Bearer "+token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)
    });
    const response = await load("/api/game?id="+id);
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json"))
      return json({error:"원본을 읽지 못했습니다. 기존 사이트와 관리자 링크를 확인하세요."},400);
    const data = await response.json();
    const game:Game = data.game;
    if (data.role!=="admin" || game?.id!==id || !Number.isSafeInteger(data.revision))
      return json({error:"기존 수업의 관리자 링크만 가져올 수 있습니다."},403);
    if (revision!=null && data.revision!==revision)
      return json({error:"원본 수업이 변경됐습니다. 수업을 멈춘 뒤 다시 가져오세요."},409);

    const sql = await db();
    game.id = digest("legacy:"+user.subject+":"+id).slice(0,32);
    const [existing] = await sql`SELECT id FROM games WHERE id=${game.id} AND owner_id=${user.subject}`;
    if (existing) {
      await sql`UPDATE games SET hidden=false WHERE id=${game.id} AND owner_id=${user.subject}`;
      return json({id:game.id,existing:true});
    }
    const prefix = `import/${game.id}/${data.revision}/`;
    const targets = game.ar?.targets || [];
    const pending:{key:string,url:string,asset:string}[] = [];
    for (const target of targets) {
      if (!/^[a-f0-9]{32}$/.test(target.id)) throw Error();
      target.key = prefix+target.id;
      if (target.problemImage) target.problemImage = target.key+"/problem";
      for (const asset of target.problemImage?["photo","target","problem"]:["photo","target"]) {
        pending.push({key:target.key+"/"+asset,url:`/api/game-ar?id=${id}&asset=${asset}&target=${target.id}`,asset});
      }
    }
    // Progress comes from immutable objects already copied, never a client-supplied cursor.
    const rows = await sql`SELECT key FROM assets WHERE key LIKE ${prefix+"%"}`;
    const saved = new Set(rows.map(r=>r.key));
    const missing = pending.filter(p=>!saved.has(p.key));
    await Promise.all(missing.slice(0,batchSize).map(async p=>{
      const file = await load(p.url);
      const contentType = file.headers.get("content-type")?.split(";")[0];
      if (!file.ok || !contentType || !(p.asset==="target"?contentType==="application/octet-stream":/^image\/(png|jpeg|webp)$/.test(contentType))) throw Error();
      const bytes = await file.arrayBuffer();
      if (!bytes.byteLength) throw Error();
      await env.BUCKET.put(p.key,bytes,{httpMetadata:{contentType}});
    }));
    if (missing.length>batchSize)
      return json({revision:data.revision,total:pending.length,done:pending.length-missing.length+batchSize});

    if (game.ar) {
      game.ar.bundle=null;
      if (game.ar.ready && targets.length) {
        game.ar.bundle=prefix+"manifest";
        await env.BUCKET.put(game.ar.bundle,JSON.stringify({parts:targets.map(t=>t.key+"/target")}),
          {customMetadata:{arFormat:"targets-v1"}});
      }
    }
    const now = Date.now();
    if (game.phase==="search" && game.searchEndsAt) {
      game.searchPausedMs=Math.max(0,game.searchEndsAt-now);
      game.searchEndsAt=null;
    }
    for (const t of game.teams) {
      t.token=fresh();
      if (t.startedAt) { t.usedMs+=Math.max(0,now-t.startedAt); t.startedAt=null; t.status="ready"; }
    }
    game.competition="team";
    for (const c of game.cards) c.secret=fresh().slice(0,12).toUpperCase();
    await sql`INSERT INTO games (id,owner_id,pin_hash,state,revision,created_at)
      VALUES (${game.id},${user.subject},${digest(game.id+pin)},${JSON.stringify(game)},0,${now})
      ON CONFLICT (id) DO NOTHING`;
    return json({id:game.id});
  } catch {
    return json({error:"가져오기가 중단됐습니다. 같은 링크로 다시 시도하면 저장된 파일부터 이어집니다."},503);
  }
}
