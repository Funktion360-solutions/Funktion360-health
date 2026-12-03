import pg from "pg";
import { readFile } from "node:fs/promises";
if(process.env.HEALTH_INSTALL_SIMULATION!=="yes")throw new Error("Explicit migration opt-in required");
if(process.env.DB_HOST!=="pgsql1.simply.com"||process.env.DB_NAME!=="akselslot_dk_db_funktion360_health")throw new Error("Unexpected target");
const c=new pg.Client({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,ssl:{rejectUnauthorized:true,...(process.env.DB_CA_CERT?{ca:process.env.DB_CA_CERT}:{})},connectionTimeoutMillis:5000,statement_timeout:20000,query_timeout:25000});
try{
 await c.connect();await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(360016001)");
 const db=await c.query("SELECT current_database() name");if(db.rows[0].name!==process.env.DB_NAME)throw new Error("Wrong target");
 const s=await c.query("SELECT to_regclass('health_simulation.runs') AS runs");
 if(!s.rows[0].runs)await c.query(await readFile(new URL("../database/012_simulation.sql",import.meta.url),"utf8"));
 const counts=await c.query("SELECT count(*)::int tables,count(*) FILTER (WHERE rowsecurity)::int rls FROM pg_tables WHERE left(schemaname,7)='health_'");
 if(counts.rows[0].tables!==49||counts.rows[0].rls!==49)throw new Error("Unexpected table state");
 const w="f3600000-0000-4000-8000-000000000001";
 const m=(await c.query("SELECT m.id FROM health_identity.memberships m JOIN health_identity.accounts a ON a.id=m.user_id WHERE m.workspace_id=$1 AND a.provider='bootstrap' AND a.provider_subject='simulation-admin' AND a.active AND m.active AND m.role='owner'",[w])).rows[0];if(!m)throw new Error("Missing admin");
 await c.query("SAVEPOINT sim_smoke");
 const control=async(op,scenario="",minutes=0)=>(await c.query("SELECT health_simulation.control($1,$2,$3,$4,$5) AS id",[w,m.id,op,scenario,minutes])).rows[0].id;
 const run=await control("create","patient_flow");await control("start");await control("advance","",15);
 const check=(await c.query("SELECT r.status,(SELECT count(*)::int FROM health_simulation.jobs j WHERE j.run_id=r.id AND j.status='done') done,(SELECT count(*)::int FROM health_emergency.visits v WHERE v.patient_id=r.patient_id) visits,(SELECT count(*)::int FROM health_laboratory.requisitions q WHERE q.patient_id=r.patient_id) reqs FROM health_simulation.runs r WHERE r.id=$1",[run])).rows[0];
 if(check.status!=="completed"||check.done!==3||check.visits!==1||check.reqs!==1)throw new Error("Scenario verification failed");
 const run2=await control("create","gateway_failure");await control("start");await control("advance","",30);
 const c2=(await c.query("SELECT r.status,(SELECT count(*)::int FROM health_simulation.jobs j WHERE j.run_id=r.id AND j.status='done') done,(SELECT enabled FROM health_integration.gateways WHERE workspace_id=$2 AND code='SIM-MEDCOM') enabled FROM health_simulation.runs r WHERE r.id=$1",[run2,w])).rows[0];
 if(c2.status!=="completed"||c2.done!==5||!c2.enabled)throw new Error("Gateway scenario failed");
 await c.query("ROLLBACK TO SAVEPOINT sim_smoke");await c.query("COMMIT");
 console.log("[simulation] COMMITTED: "+JSON.stringify({...counts.rows[0],patientArrivalLabQueueGatewayScenario:"PASS (rolled back)"}));
}catch(e){await c.query("ROLLBACK").catch(()=>{});console.error("[simulation] FAILED: "+(typeof e.code==="string"&&/^[A-Z0-9_]{1,60}$/.test(e.code)?e.code:"VERIFICATION_FAILED"));process.exitCode=1;}finally{await c.end().catch(()=>{});}
