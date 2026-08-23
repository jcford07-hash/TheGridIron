const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const clean=v=>String(v??"").trim(),norm=v=>clean(v).toLowerCase(),id=()=>crypto.randomUUID();

async function hash(v){const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(v)));return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,"0")).join("")}
async function init(db){await db.batch([
db.prepare("CREATE TABLE IF NOT EXISTS board(id INTEGER PRIMARY KEY,top_team TEXT NOT NULL DEFAULT 'TOP TEAM',left_team TEXT NOT NULL DEFAULT 'LEFT TEAM',top_numbers TEXT NOT NULL DEFAULT '[]',left_numbers TEXT NOT NULL DEFAULT '[]',locked INTEGER NOT NULL DEFAULT 0)"),
db.prepare("INSERT OR IGNORE INTO board(id) VALUES(1)"),
db.prepare("CREATE TABLE IF NOT EXISTS customers(id TEXT PRIMARY KEY,name TEXT NOT NULL,name_norm TEXT NOT NULL UNIQUE,contact_norm TEXT NOT NULL,token TEXT NOT NULL UNIQUE,joined_at TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'waiting',turn_started_at TEXT)"),
db.prepare("CREATE INDEX IF NOT EXISTS idx_customer_joined ON customers(joined_at)"),
db.prepare("CREATE TABLE IF NOT EXISTS squares(idx INTEGER PRIMARY KEY,customer_id TEXT,owner_name TEXT NOT NULL,customization TEXT NOT NULL DEFAULT '',claimed_at TEXT NOT NULL)"),
db.prepare("CREATE TABLE IF NOT EXISTS admin_sessions(token_hash TEXT PRIMARY KEY,created_at TEXT NOT NULL,expires_at TEXT NOT NULL)")
])}
async function advance(db){
 const board=await db.prepare("SELECT locked FROM board WHERE id=1").first();if(+board?.locked===1)return;
 let active=await db.prepare("SELECT * FROM customers WHERE status='active' ORDER BY joined_at LIMIT 1").first();
 if(active?.turn_started_at&&Date.now()-new Date(active.turn_started_at).getTime()>=900000){await db.prepare("UPDATE customers SET status='skipped' WHERE id=?").bind(active.id).run();active=null}
 if(!active){const n=await db.prepare("SELECT id FROM customers WHERE status='waiting' ORDER BY joined_at LIMIT 1").first();if(n)await db.prepare("UPDATE customers SET status='active',turn_started_at=? WHERE id=?").bind(new Date().toISOString(),n.id).run()}
 const c=await db.prepare("SELECT COUNT(*) n FROM squares").first();if(+c?.n>=100)await db.prepare("UPDATE board SET locked=1 WHERE id=1").run()
}
async function state(db){await advance(db);const board=await db.prepare("SELECT * FROM board WHERE id=1").first();const q=await db.prepare("SELECT id,name,status,joined_at,turn_started_at FROM customers ORDER BY joined_at").all();const s=await db.prepare("SELECT idx,customer_id,owner_name,customization FROM squares ORDER BY idx").all();return{board,queue:q.results||[],squares:s.results||[]}}
async function body(r){try{return await r.json()}catch{return{}}}
async function makeSession(db){const t=id()+"-"+id(),h=await hash(t),now=new Date(),exp=new Date(now.getTime()+43200000);await db.prepare("DELETE FROM admin_sessions WHERE expires_at<?").bind(now.toISOString()).run();await db.prepare("INSERT INTO admin_sessions VALUES(?,?,?)").bind(h,now.toISOString(),exp.toISOString()).run();return t}
async function auth(r,db){const h=r.headers.get("authorization")||"";if(!h.startsWith("Bearer "))return false;const s=await db.prepare("SELECT token_hash FROM admin_sessions WHERE token_hash=? AND expires_at>?").bind(await hash(h.slice(7).trim()),new Date().toISOString()).first();return!!s}
const valid=a=>Array.isArray(a)&&a.length===10&&new Set(a).size===10&&a.every(n=>Number.isInteger(n)&&n>=0&&n<=9);

export async function onRequest({request,env}){
 try{
  if(!env.DB)return json({error:"D1 binding DB is missing"},503);
  await init(env.DB);const p=new URL(request.url).pathname.replace(/^\/api/,"")||"/",m=request.method.toUpperCase();
  if(p==="/state"&&m==="GET")return json(await state(env.DB));
  if(p==="/join"&&m==="POST"){const d=await body(request),name=clean(d.name),contact=norm(d.contact);if(!name||!contact)return json({error:"Name and phone/email required"},400);const e=await env.DB.prepare("SELECT * FROM customers WHERE name_norm=?").bind(norm(name)).first();if(e){if(e.contact_norm!==contact)return json({error:"That display name is already in use"},409);return json({returning:true,customer:{id:e.id,name:e.name,token:e.token},state:await state(env.DB)})}const cid=id(),token=id();await env.DB.prepare("INSERT INTO customers(id,name,name_norm,contact_norm,token,joined_at,status) VALUES(?,?,?,?,?,?,'waiting')").bind(cid,name,norm(name),contact,token,new Date().toISOString()).run();await advance(env.DB);return json({returning:false,customer:{id:cid,name,token},state:await state(env.DB)})}
  if(p==="/confirm"&&m==="POST"){const d=await body(request),c=await env.DB.prepare("SELECT * FROM customers WHERE id=? AND token=?").bind(clean(d.customer_id),clean(d.token)).first();if(!c)return json({error:"Customer session invalid"},401);await advance(env.DB);const cur=await env.DB.prepare("SELECT * FROM customers WHERE id=?").bind(c.id).first();if(cur?.status!=="active")return json({error:"It is not your turn"},409);const picks=[...new Map((Array.isArray(d.picks)?d.picks:[]).map(x=>[+x.idx,x])).values()];if(!picks.length)return json({error:"Select at least one square"},400);for(const x of picks){if(!Number.isInteger(+x.idx)||+x.idx<0||+x.idx>99)return json({error:"Invalid square"},400);if(await env.DB.prepare("SELECT idx FROM squares WHERE idx=?").bind(+x.idx).first())return json({error:`Square #${+x.idx+1} already claimed`},409)}for(const x of picks)await env.DB.prepare("INSERT INTO squares VALUES(?,?,?,?,?)").bind(+x.idx,c.id,c.name,clean(x.customization).slice(0,60),new Date().toISOString()).run();await env.DB.prepare("UPDATE customers SET status='done' WHERE id=?").bind(c.id).run();await advance(env.DB);return json({ok:true,state:await state(env.DB)})}
  if(p==="/admin/login"&&m==="POST"){if(!env.ADMIN_EMAIL||!env.ADMIN_PASSWORD)return json({error:"ADMIN_EMAIL or ADMIN_PASSWORD is missing"},503);const d=await body(request);if(norm(d.email)!==norm(env.ADMIN_EMAIL)||clean(d.password)!==String(env.ADMIN_PASSWORD))return json({error:"Incorrect admin email or password"},401);return json({ok:true,token:await makeSession(env.DB)})}
  if(p.startsWith("/admin/")){if(!(await auth(request,env.DB)))return json({error:"Admin authorization required"},401);const d=await body(request);
   if(p==="/admin/teams"){await env.DB.prepare("UPDATE board SET top_team=?,left_team=? WHERE id=1").bind(clean(d.top_team||"TOP TEAM").slice(0,40),clean(d.left_team||"LEFT TEAM").slice(0,40)).run();return json({ok:true,state:await state(env.DB)})}
   if(p==="/admin/numbers"){if(!valid(d.top_numbers)||!valid(d.left_numbers))return json({error:"Numbers must be 0-9 without duplicates"},400);await env.DB.prepare("UPDATE board SET top_numbers=?,left_numbers=? WHERE id=1").bind(JSON.stringify(d.top_numbers),JSON.stringify(d.left_numbers)).run();return json({ok:true,state:await state(env.DB)})}
   if(p==="/admin/skip"){const a=await env.DB.prepare("SELECT id FROM customers WHERE status='active' LIMIT 1").first();if(a)await env.DB.prepare("UPDATE customers SET status='skipped' WHERE id=?").bind(a.id).run();await advance(env.DB);return json({ok:true,state:await state(env.DB)})}
   if(p==="/admin/lock"){await env.DB.prepare("UPDATE board SET locked=1 WHERE id=1").run();return json({ok:true,state:await state(env.DB)})}
   if(p==="/admin/reset"){await env.DB.batch([env.DB.prepare("DELETE FROM squares"),env.DB.prepare("DELETE FROM customers"),env.DB.prepare("DELETE FROM admin_sessions"),env.DB.prepare("UPDATE board SET locked=0,top_numbers='[]',left_numbers='[]' WHERE id=1")]);return json({ok:true,state:await state(env.DB)})}
   if(p==="/admin/square"){const i=+d.idx;if(!Number.isInteger(i)||i<0||i>99)return json({error:"Invalid square"},400);if(d.clear){await env.DB.prepare("DELETE FROM squares WHERE idx=?").bind(i).run();await env.DB.prepare("UPDATE board SET locked=0 WHERE id=1").run();return json({ok:true,state:await state(env.DB)})}const owner=clean(d.owner_name);if(!owner)return json({error:"Owner required"},400);const e=await env.DB.prepare("SELECT idx FROM squares WHERE idx=?").bind(i).first();if(e)await env.DB.prepare("UPDATE squares SET owner_name=?,customization=? WHERE idx=?").bind(owner,clean(d.customization).slice(0,60),i).run();else await env.DB.prepare("INSERT INTO squares VALUES(?,?,?,?,?)").bind(i,null,owner,clean(d.customization).slice(0,60),new Date().toISOString()).run();return json({ok:true,state:await state(env.DB)})}
  }
  return json({error:"Not found"},404)
 }catch(e){console.error(e);return json({error:"Server error: "+String(e?.message||e)},500)}
}
