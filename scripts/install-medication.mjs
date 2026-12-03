import pg from "pg";
import { readFile } from "node:fs/promises";
if(process.env.HEALTH_INSTALL_MEDICATION!=="yes")throw new Error("Explicit migration opt-in required");
if(process.env.DB_HOST!=="pgsql1.simply.com"||process.env.DB_NAME!=="akselslot_dk_db_funktion360_health")throw new Error("Unexpected target");
const c=new pg.Client({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,ssl:{rejectUnauthorized:true,...(process.env.DB_CA_CERT?{ca:process.env.DB_CA_CERT}:{})},connectionTimeoutMillis:5000,statement_timeout:20000,query_timeout:25000});
try {
 await c.connect();await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(360008001)");
 const db=await c.query("SELECT current_database() name");if(db.rows[0].name!==process.env.DB_NAME)throw new Error("Wrong target");
 const s=await c.query("SELECT nspname FROM pg_namespace WHERE nspname='health_medication'");
 if(s.rowCount===0)await c.query(await readFile(new URL("../database/004_medication.sql",import.meta.url),"utf8"));
 const counts=await c.query("SELECT count(*)::int tables,count(*) FILTER (WHERE rowsecurity)::int rls FROM pg_tables WHERE left(schemaname,7)='health_'");
 if(counts.rows[0].tables!==18||counts.rows[0].rls!==18)throw new Error("Unexpected table state");
 const w="f3600000-0000-4000-8000-000000000001";
 const m=await c.query("SELECT m.id FROM health_identity.memberships m JOIN health_identity.accounts a ON a.id=m.user_id WHERE m.workspace_id=$1 AND a.provider='bootstrap' AND a.provider_subject='simulation-admin' AND a.active AND m.active AND m.role='owner'",[w]);
 const u=await c.query("SELECT u.id,u.organization_id FROM health_organization.units u JOIN health_organization.organizations o ON o.id=u.organization_id AND o.workspace_id=u.workspace_id WHERE u.workspace_id=$1 AND o.kind='practice' LIMIT 1",[w]);
 const p=await c.query("SELECT id FROM health_medication.products WHERE workspace_id=$1 AND product_code='SIM-MED-001'",[w]);
 const n=await c.query("SELECT count(*)::int n FROM health_medication.products WHERE workspace_id=$1",[w]);
 if(m.rowCount!==1||u.rowCount!==1||p.rowCount!==1||n.rows[0].n!==6)throw new Error("Missing fixtures");
 await c.query("SAVEPOINT medication_smoke");
 const patient=await c.query("INSERT INTO health_registry.patients(workspace_id,patient_number,given_name,family_name,birth_date) VALUES($1,'SIM-999999999998','Testpatient','Medication smoke','2000-01-01') RETURNING id",[w]);
 const ids=[w,patient.rows[0].id,u.rows[0].organization_id,u.rows[0].id,m.rows[0].id];
 const o=await c.query("INSERT INTO health_medication.orders(workspace_id,patient_id,organization_id,unit_id,author_membership_id,product_id,schedule_label) VALUES($1,$2,$3,$4,$5,$6,'SIM-A') RETURNING id",[...ids,p.rows[0].id]);
 const order=o.rows[0].id;
 const issue=async(replaces)=>c.query("INSERT INTO health_medication.prescriptions(workspace_id,patient_id,organization_id,unit_id,author_membership_id,order_id,prescription_number,replaces_id) VALUES($1,$2,$3,$4,$5,$6,'SIM-RX-'||upper(replace(gen_random_uuid()::text,'-','')),$7) RETURNING id",[...ids,order,replaces]);
 const first=(await issue(null)).rows[0].id;
 await c.query("SAVEPOINT duplicate_rx");
 try{await issue(null);throw new Error("Duplicate open prescription accepted");}catch(e){if(e.code!=="23505")throw e;await c.query("ROLLBACK TO SAVEPOINT duplicate_rx");}
 await c.query("UPDATE health_medication.prescriptions SET status='replaced' WHERE id=$1",[first]);
 const second=(await issue(first)).rows[0].id;
 await c.query("UPDATE health_medication.orders SET status='paused' WHERE id=$1",[order]);
 await c.query("UPDATE health_medication.prescriptions SET status='cancelled' WHERE id=$1",[second]);
 await c.query("INSERT INTO health_audit.events(workspace_id,patient_id,organization_id,unit_id,actor_membership_id,action,entity_id) VALUES($1,$2,$3,$4,$5,'prescription.renew',$6)",[...ids,second]);
 const check=await c.query("SELECT count(*)::int n FROM health_medication.prescriptions p JOIN health_medication.orders o ON o.id=p.order_id JOIN health_audit.events e ON e.entity_id=p.id WHERE p.id=$1 AND p.replaces_id=$2 AND p.status='cancelled' AND o.status='paused'",[second,first]);if(check.rows[0].n!==1)throw new Error("Verification failed");
 await c.query("ROLLBACK TO SAVEPOINT medication_smoke");await c.query("COMMIT");
 console.log("[medication] COMMITTED: "+JSON.stringify({...counts.rows[0],syntheticProducts:n.rows[0].n,orderPrescriptionRenewalAudit:"PASS (rolled back)",duplicateOpenPrescription:"BLOCKED"}));
}catch(e){await c.query("ROLLBACK").catch(()=>{});console.error("[medication] FAILED: "+(typeof e.code==="string"&&/^[A-Z0-9_]{1,60}$/.test(e.code)?e.code:"VERIFICATION_FAILED"));process.exitCode=1;}finally{await c.end().catch(()=>{});}
