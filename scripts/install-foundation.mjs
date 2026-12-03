import pg from "pg";
import { readFile } from "node:fs/promises";
if(process.env.HEALTH_INSTALL_FOUNDATION !== "yes") throw new Error("Explicit migration opt-in required");
const keys=["DB_HOST","DB_PORT","DB_NAME","DB_USER","DB_PASSWORD"];
if(keys.some(k=>!process.env[k])) throw new Error("Database configuration incomplete");
if(process.env.DB_HOST!=="pgsql1.simply.com" || process.env.DB_NAME!=="akselslot_dk_db_funktion360_health") throw new Error("Unexpected database target");
const client=new pg.Client({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,ssl:{rejectUnauthorized:true,...(process.env.DB_CA_CERT?{ca:process.env.DB_CA_CERT}:{})},connectionTimeoutMillis:5000,query_timeout:25000,statement_timeout:20000,application_name:"funktion360-foundation-migration"});
let committed=false;
try {
 await client.connect();
 await client.query("BEGIN");
 await client.query("SELECT pg_advisory_xact_lock(360004001)");
 const identity=await client.query("SELECT current_database() AS name");
 if(identity.rows[0].name!==process.env.DB_NAME)throw new Error("Unexpected database");
 const existing=await client.query("SELECT nspname FROM pg_namespace WHERE left(nspname,7)='health_'");
 const expected=["health_identity","health_simulation","health_organization","health_registry"];
 if(existing.rowCount===0){
   await client.query(await readFile(new URL("../database/001_foundation.sql",import.meta.url),"utf8"));
   await client.query(await readFile(new URL("../database/001_demo_seed.sql",import.meta.url),"utf8"));
 }else if(existing.rowCount!==4 || !existing.rows.every(r=>expected.includes(r.nspname))){
   throw new Error("Unexpected existing health schemas; migration stopped");
 }
 const counts=await client.query("SELECT count(*)::int AS tables, count(*) FILTER(WHERE rowsecurity)::int AS rls FROM pg_tables WHERE left(schemaname,7)='health_'");
 if(counts.rows[0].tables!==11 || counts.rows[0].rls!==11) throw new Error("Foundation verification failed");
 const acl=await client.query("SELECT count(*)::int AS grants FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a WHERE left(n.nspname,7)='health_' AND a.grantee=0");
 if(acl.rows[0].grants!==0) throw new Error("Unexpected PUBLIC schema access");
 const demo=await client.query("SELECT (SELECT count(*)::int FROM health_simulation.workspaces WHERE id='f3600000-0000-4000-8000-000000000001') workspaces,(SELECT count(*)::int FROM health_organization.organizations WHERE workspace_id='f3600000-0000-4000-8000-000000000001') organizations,(SELECT count(*)::int FROM health_identity.staff WHERE workspace_id='f3600000-0000-4000-8000-000000000001') staff,(SELECT count(*)::int FROM health_registry.patients WHERE workspace_id='f3600000-0000-4000-8000-000000000001' AND synthetic) patients");
 const d=demo.rows[0];if(d.workspaces!==1||d.organizations!==6||d.staff!==6||d.patients!==3)throw new Error("Unexpected demo counts");
 await client.query("SAVEPOINT constraint_test");
 try {
  await client.query("INSERT INTO health_registry.patients(workspace_id,patient_number,given_name,family_name,birth_date) VALUES ('f3600000-0000-4000-8000-000000000001','INVALID','Test','Test','1980-01-01')");
  throw new Error("Invalid ID accepted");
 } catch(e){if(e.code!=="23514")throw e;await client.query("ROLLBACK TO SAVEPOINT constraint_test");}
 await client.query("COMMIT");committed=true;
 console.log("[foundation] COMMITTED: "+JSON.stringify({...counts.rows[0],...d,publicSchemaGrants:0,syntheticIdConstraint:"PASS"}));
} catch(e){if(!committed)await client.query("ROLLBACK").catch(()=>{});console.error("[foundation] FAILED: "+(typeof e.code==="string"&&/^[A-Z0-9_]{1,60}$/.test(e.code)?e.code:"VERIFICATION_FAILED"));process.exitCode=1;}finally{await client.end().catch(()=>{});}
