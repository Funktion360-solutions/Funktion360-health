import pg from "pg";
import { readFile } from "node:fs/promises";
if(process.env.HEALTH_INSTALL_HOSPITAL!=="yes")throw new Error("Explicit migration opt-in required");
if(process.env.DB_HOST!=="pgsql1.simply.com"||process.env.DB_NAME!=="akselslot_dk_db_funktion360_health")throw new Error("Unexpected target");
const c=new pg.Client({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,ssl:{rejectUnauthorized:true,...(process.env.DB_CA_CERT?{ca:process.env.DB_CA_CERT}:{})},connectionTimeoutMillis:5000,statement_timeout:20000,query_timeout:25000});
try {
 await c.connect();await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(360010001)");
 const db=await c.query("SELECT current_database() name");if(db.rows[0].name!==process.env.DB_NAME)throw new Error("Wrong target");
 const s=await c.query("SELECT nspname FROM pg_namespace WHERE nspname='health_hospital'");
 if(s.rowCount===0)await c.query(await readFile(new URL("../database/006_hospital.sql",import.meta.url),"utf8"));
 const counts=await c.query("SELECT count(*)::int tables,count(*) FILTER (WHERE rowsecurity)::int rls FROM pg_tables WHERE left(schemaname,7)='health_'");
 if(counts.rows[0].tables!==26||counts.rows[0].rls!==26)throw new Error("Unexpected table state");
 const w="f3600000-0000-4000-8000-000000000001";
 const m=(await c.query("SELECT m.id FROM health_identity.memberships m JOIN health_identity.accounts a ON a.id=m.user_id WHERE m.workspace_id=$1 AND a.provider='bootstrap' AND a.provider_subject='simulation-admin' AND a.active AND m.active AND m.role='owner'",[w])).rows[0];
 const beds=(await c.query("SELECT b.* FROM health_hospital.beds b WHERE b.workspace_id=$1 AND b.active AND NOT EXISTS(SELECT 1 FROM health_hospital.bed_assignments a WHERE a.workspace_id=b.workspace_id AND a.bed_id=b.id AND a.ended_at IS NULL) ORDER BY unit_id,code",[w])).rows;
 const b=beds[0],target=beds.find(x=>x.organization_id===b?.organization_id&&x.unit_id!==b?.unit_id);
 if(!m||!b||!target)throw new Error("Missing fixtures");
 await c.query("SAVEPOINT hospital_smoke");
 const patient=(await c.query("INSERT INTO health_registry.patients(workspace_id,patient_number,given_name,family_name,birth_date) VALUES($1,'SIM-999999999996','Testpatient','Hospital smoke','2000-01-01') RETURNING id",[w])).rows[0].id;
 const a=(await c.query("INSERT INTO health_hospital.admissions(workspace_id,patient_id,organization_id,author_membership_id,admission_number,reason) VALUES($1,$2,$3,$4,'SIM-IND-'||upper(replace(gen_random_uuid()::text,'-','')),'Observation') RETURNING id",[w,patient,b.organization_id,m.id])).rows[0];
 const assign=async bed=>c.query("INSERT INTO health_hospital.bed_assignments(workspace_id,admission_id,patient_id,organization_id,unit_id,bed_id) VALUES($1,$2,$3,$4,$5,$6)",[w,a.id,patient,bed.organization_id,bed.unit_id,bed.id]);
 await assign(b);
 await c.query("SAVEPOINT duplicate_bed");
 try{await assign(b);throw new Error("Duplicate assignment accepted");}catch(e){if(e.code!=="23505")throw e;await c.query("ROLLBACK TO SAVEPOINT duplicate_bed");}
 await c.query("UPDATE health_hospital.bed_assignments SET ended_at=now() WHERE workspace_id=$1 AND admission_id=$2 AND ended_at IS NULL",[w,a.id]);await assign(target);
 const note=(await c.query("INSERT INTO health_clinical.journal_notes(workspace_id,patient_id,organization_id,unit_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,'SIM-epikrise smoke test') RETURNING id",[w,patient,target.organization_id,target.unit_id,m.id])).rows[0];
 await c.query("INSERT INTO health_hospital.documents(workspace_id,admission_id,patient_id,organization_id,unit_id,journal_note_id,kind) VALUES($1,$2,$3,$4,$5,$6,'discharge')",[w,a.id,patient,target.organization_id,target.unit_id,note.id]);
 await c.query("UPDATE health_hospital.bed_assignments SET ended_at=now() WHERE workspace_id=$1 AND admission_id=$2 AND ended_at IS NULL",[w,a.id]);
 await c.query("UPDATE health_hospital.admissions SET status='discharged',discharged_at=now() WHERE workspace_id=$1 AND id=$2",[w,a.id]);
 await c.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,'hospital.discharge',$3,$4,$5,$6)",[w,m.id,patient,a.id,target.organization_id,target.unit_id]);
 const check=await c.query("SELECT (SELECT count(*)::int FROM health_hospital.bed_assignments WHERE admission_id=$1 AND ended_at IS NULL) active_beds,(SELECT count(*)::int FROM health_hospital.bed_assignments WHERE admission_id=$1) assignments,(SELECT count(*)::int FROM health_hospital.documents WHERE admission_id=$1 AND kind='discharge') epicrisis,(SELECT count(*)::int FROM health_hospital.admissions WHERE id=$1 AND status='discharged') discharged",[a.id]);
 const r=check.rows[0];if(r.active_beds!==0||r.assignments!==2||r.epicrisis!==1||r.discharged!==1)throw new Error("Verification failed");
 await c.query("ROLLBACK TO SAVEPOINT hospital_smoke");
 const seed=await c.query("SELECT count(*)::int beds,count(distinct unit_id)::int units FROM health_hospital.beds WHERE workspace_id=$1",[w]);
 await c.query("COMMIT");
 console.log("[hospital] COMMITTED: "+JSON.stringify({...counts.rows[0],...seed.rows[0],admitTransferDischargeJournalAudit:"PASS (rolled back)",duplicateAssignment:"BLOCKED"}));
}catch(e){await c.query("ROLLBACK").catch(()=>{});console.error("[hospital] FAILED: "+(typeof e.code==="string"&&/^[A-Z0-9_]{1,60}$/.test(e.code)?e.code:"VERIFICATION_FAILED"));process.exitCode=1;}finally{await c.end().catch(()=>{});}
