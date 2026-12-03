import pg from "pg";
import { readFile } from "node:fs/promises";
if(process.env.HEALTH_INSTALL_CORE!=="yes")throw new Error("Explicit migration opt-in required");
if(process.env.DB_HOST!=="pgsql1.simply.com"||process.env.DB_NAME!=="akselslot_dk_db_funktion360_health")throw new Error("Unexpected target");
const c=new pg.Client({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,ssl:{rejectUnauthorized:true,...(process.env.DB_CA_CERT?{ca:process.env.DB_CA_CERT}:{})},connectionTimeoutMillis:5000,statement_timeout:20000,query_timeout:25000});
try {
 await c.connect();await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(360006001)");
 const db=await c.query("SELECT current_database() name");if(db.rows[0].name!==process.env.DB_NAME)throw new Error("Wrong target");
 const s=await c.query("SELECT nspname FROM pg_namespace WHERE nspname IN ('health_clinical','health_audit')");
 if(s.rowCount===0)await c.query(await readFile(new URL("../database/002_core.sql",import.meta.url),"utf8"));
 else if(s.rowCount!==2)throw new Error("Unexpected schema state");
 const counts=await c.query("SELECT count(*)::int tables,count(*) FILTER (WHERE rowsecurity)::int rls FROM pg_tables WHERE left(schemaname,7)='health_'");
 if(counts.rows[0].tables!==13||counts.rows[0].rls!==13)throw new Error("Unexpected table state");
 const w="f3600000-0000-4000-8000-000000000001";
 const m=await c.query("SELECT m.id FROM health_identity.memberships m JOIN health_identity.accounts a ON a.id=m.user_id WHERE m.workspace_id=$1 AND a.provider='bootstrap' AND a.provider_subject='simulation-admin' AND a.active AND m.active AND m.role='owner'",[w]);if(m.rowCount!==1)throw new Error("Admin missing");
 const u=await c.query("SELECT id,organization_id FROM health_organization.units WHERE workspace_id=$1 LIMIT 1",[w]);if(u.rowCount!==1)throw new Error("Unit missing");
 await c.query("SAVEPOINT core_smoke");
 const patient=await c.query("INSERT INTO health_registry.patients(workspace_id,patient_number,given_name,family_name,birth_date) VALUES($1,'SIM-999999999999','Testpatient','Smoke test','2000-01-01') RETURNING id",[w]);
 const ids=[w,patient.rows[0].id,u.rows[0].organization_id,u.rows[0].id,m.rows[0].id];
 const note=await c.query("INSERT INTO health_clinical.journal_notes(workspace_id,patient_id,organization_id,unit_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,'Synthetic smoke test') RETURNING id",ids);
 await c.query("INSERT INTO health_audit.events(workspace_id,patient_id,organization_id,unit_id,actor_membership_id,action,entity_id) VALUES($1,$2,$3,$4,$5,'journal.create',$6)",[...ids,note.rows[0].id]);
 const check=await c.query("SELECT count(*)::int n FROM health_audit.events WHERE workspace_id=$1 AND entity_id=$2",[w,note.rows[0].id]);if(check.rows[0].n!==1)throw new Error("Audit verification failed");
 await c.query("ROLLBACK TO SAVEPOINT core_smoke");await c.query("COMMIT");
 console.log("[core] COMMITTED: "+JSON.stringify({...counts.rows[0],patientNoteAuditSmoke:"PASS (rolled back)"}));
}catch(e){await c.query("ROLLBACK").catch(()=>{});console.error("[core] FAILED: "+(typeof e.code==="string"&&/^[A-Z0-9_]{1,60}$/.test(e.code)?e.code:"VERIFICATION_FAILED"));process.exitCode=1;}finally{await c.end().catch(()=>{});}
