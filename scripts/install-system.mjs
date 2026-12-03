import pg from "pg";
import { readFile } from "node:fs/promises";
if(process.env.HEALTH_INSTALL_SYSTEM!=="yes")throw new Error("Explicit migration opt-in required");
if(process.env.DB_HOST!=="pgsql1.simply.com"||process.env.DB_NAME!=="akselslot_dk_db_funktion360_health")throw new Error("Unexpected target");
const c=new pg.Client({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,ssl:{rejectUnauthorized:true,...(process.env.DB_CA_CERT?{ca:process.env.DB_CA_CERT}:{})},connectionTimeoutMillis:5000,statement_timeout:20000,query_timeout:25000});
try{
 await c.connect();await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(360019001)");
 const db=await c.query("SELECT current_database() name");if(db.rows[0].name!==process.env.DB_NAME)throw new Error("Wrong target");
 const s=await c.query("SELECT to_regclass('health_identity.system_config') AS installed");
 if(!s.rows[0].installed)await c.query(await readFile(new URL("../database/014_system.sql",import.meta.url),"utf8"));
 const counts=await c.query("SELECT count(*)::int tables,count(*) FILTER (WHERE rowsecurity)::int rls FROM pg_tables WHERE left(schemaname,7)='health_'");
 if(counts.rows[0].tables!==57||counts.rows[0].rls!==57)throw new Error("Unexpected table state");
 const w="f3600000-0000-4000-8000-000000000001";
 const owner=(await c.query("SELECT m.id FROM health_identity.memberships m JOIN health_identity.accounts a ON a.id=m.user_id WHERE m.workspace_id=$1 AND a.provider='bootstrap' AND a.provider_subject='simulation-admin' AND a.active AND m.active AND m.role='owner'",[w])).rows[0];if(!owner)throw new Error("Missing admin");
 await c.query("SAVEPOINT system_smoke");
 const a=(await c.query("INSERT INTO health_identity.accounts(provider,provider_subject) VALUES('local','sim-mail-smoke-'||gen_random_uuid()::text) RETURNING id")).rows[0].id;
 const m=(await c.query("INSERT INTO health_identity.memberships(workspace_id,user_id,role) VALUES($1,$2,'viewer') RETURNING id",[w,a])).rows[0].id;
 const staff=await c.query("INSERT INTO health_identity.staff(workspace_id,user_id,organization_id,unit_id,display_name,profession,sim_authorization_id) SELECT workspace_id,$2,organization_id,unit_id,'Simulationsmedarbejder Smoke',profession,'SIM-AUTH-'||gen_random_uuid()::text FROM health_identity.staff WHERE workspace_id=$1 AND unit_id IS NOT NULL LIMIT 1 RETURNING id",[w,a]);if(staff.rowCount!==1)throw new Error("Missing staff fixture");
 const set=async(actor,enabled)=>c.query("SELECT health_identity.set_system_config($1,$2,$3,'normal')",[w,actor,enabled]);
 const send=async()=>c.query("SELECT health_identity.send_internal_mail($1,$2,$3,'SIM test','Fiktiv intern testbesked') AS id",[w,owner.id,m]);
 async function denied(fn){await c.query("SAVEPOINT expect_denied");let failed=false;try{await fn()}catch(e){if(e.code!=="42501")throw e;failed=true;await c.query("ROLLBACK TO SAVEPOINT expect_denied");}await c.query("RELEASE SAVEPOINT expect_denied");if(!failed)throw new Error("Unauthorized operation succeeded");}
 await set(owner.id,true);
 const id=(await send()).rows[0].id;
 await denied(()=>c.query("SELECT health_identity.read_internal_mail($1,$2,$3)",[w,owner.id,id]));
 await denied(()=>set(m,false));
 await c.query("SELECT health_identity.read_internal_mail($1,$2,$3)",[w,m,id]);
 await c.query("SELECT health_identity.read_internal_mail($1,$2,$3)",[w,m,id]);
 const check=(await c.query("SELECT read_at IS NOT NULL AS read,(SELECT count(*)::int FROM health_identity.system_events WHERE workspace_id=$1 AND entity_id=$2) events FROM health_identity.internal_mail WHERE workspace_id=$1 AND id=$2",[w,id])).rows[0];if(!check.read||check.events!==2)throw new Error("Mail verification failed");
 await set(owner.id,false);await denied(send);await set(owner.id,true);
 await c.query("UPDATE health_identity.accounts SET active=false WHERE id=$1",[a]);await denied(send);
 await c.query("ROLLBACK TO SAVEPOINT system_smoke");await c.query("COMMIT");
 console.log("[system] COMMITTED: "+JSON.stringify({...counts.rows[0],mailSendReadRecipientIsolationConfigAuthorizationDisabledMailInactiveRecipient:"PASS (rolled back)"}));
}catch(e){await c.query("ROLLBACK").catch(()=>{});console.error("[system] FAILED: "+(typeof e.code==="string"&&/^[A-Z0-9_]{1,60}$/.test(e.code)?e.code:"VERIFICATION_FAILED"));process.exitCode=1;}finally{await c.end().catch(()=>{});}
