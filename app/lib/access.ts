import { createHash, timingSafeEqual, randomBytes, scrypt } from "node:crypto";
import { cookies } from "next/headers";
import pg from "pg";
const workspace="f3600000-0000-4000-8000-000000000001";
const cookieName="health_session_v2";
function secret(){const p=process.env.HEALTH_ADMIN_PASSWORD;return p&&p.length>=32?p:null;}
function equal(a:string,b:string){return timingSafeEqual(createHash("sha256").update(a).digest(),createHash("sha256").update(b).digest());}
export function configured(){return !!secret();}
function hashToken(token:string){return createHash("sha256").update(token).digest("hex");}
function passwordHash(password:string,salt:string):Promise<string>{return new Promise((resolve,reject)=>scrypt(password,Buffer.from(salt,"hex"),64,{N:16384,r:8,p:1,maxmem:33554432},(err,key)=>err?reject(err):resolve(key.toString("hex"))));}
async function tokenHash(){const token=(await cookies()).get(cookieName)?.value;return token&&/^[A-Za-z0-9_-]{43}$/.test(token)?hashToken(token):null;}
async function identity(client:pg.PoolClient){
 const hash=await tokenHash();if(!hash)return null;
 const r=await client.query("SELECT m.id,m.role,a.id AS account_id,a.provider,a.provider_subject,s.id AS staff_id,s.organization_id,s.unit_id,s.display_name FROM health_identity.sessions x JOIN health_identity.memberships m ON m.workspace_id=x.workspace_id AND m.id=x.membership_id AND m.active JOIN health_identity.accounts a ON a.id=m.user_id AND a.active LEFT JOIN health_identity.staff s ON s.workspace_id=m.workspace_id AND s.user_id=a.id AND s.active WHERE x.workspace_id=$1 AND x.token_hash=$2 AND x.revoked_at IS NULL AND x.expires_at>now() AND ((m.role='owner' AND a.provider='bootstrap' AND a.provider_subject='simulation-admin') OR (m.role='viewer' AND a.provider='local' AND s.id IS NOT NULL))",[workspace,hash]);
 return r.rowCount===1?r.rows[0]:null;
}
export async function beginLogin(username:string,password:string){
 const user=username.trim().toLowerCase();if(!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(user)||password.length>512||!password.length)return null;
 const c=await getPool().connect();let result:string|null=null,token="";
 try{
  await c.query("BEGIN");
  // Serialize the short rate-limit reservation, then release before expensive hashing.
  await c.query("SELECT pg_advisory_xact_lock(360017002)");
  const limit=await c.query("INSERT INTO health_identity.login_limits(workspace_id,bucket,attempts) VALUES($1,$2,1) ON CONFLICT(workspace_id,bucket) DO UPDATE SET attempts=CASE WHEN health_identity.login_limits.window_start<now()-interval '15 minutes' THEN 1 ELSE health_identity.login_limits.attempts+1 END,window_start=CASE WHEN health_identity.login_limits.window_start<now()-interval '15 minutes' THEN now() ELSE health_identity.login_limits.window_start END RETURNING attempts",[workspace,"global"]);
  if(limit.rows[0].attempts>60){await c.query("COMMIT");return null;}
  const per=await c.query("INSERT INTO health_identity.login_limits(workspace_id,bucket,attempts) VALUES($1,$2,1) ON CONFLICT(workspace_id,bucket) DO UPDATE SET attempts=CASE WHEN health_identity.login_limits.window_start<now()-interval '15 minutes' THEN 1 ELSE health_identity.login_limits.attempts+1 END,window_start=CASE WHEN health_identity.login_limits.window_start<now()-interval '15 minutes' THEN now() ELSE health_identity.login_limits.window_start END RETURNING attempts",[workspace,"user:"+user]);
  await c.query("COMMIT");if(per.rows[0].attempts>8)return null;
  const r=await c.query("SELECT a.id AS account_id,m.id,m.role,k.salt,k.password_hash FROM health_identity.accounts a JOIN health_identity.memberships m ON m.user_id=a.id AND m.active LEFT JOIN health_identity.credentials k ON k.account_id=a.id LEFT JOIN health_identity.staff s ON s.workspace_id=m.workspace_id AND s.user_id=a.id AND s.active WHERE m.workspace_id=$1 AND a.active AND ((a.provider='bootstrap' AND a.provider_subject='simulation-admin' AND m.role='owner' AND $2='simulation-admin') OR (a.provider='local' AND a.provider_subject=$2 AND m.role='viewer' AND s.id IS NOT NULL))",[workspace,user]);
  const a=r.rows[0],p=secret();
  const derived=await passwordHash(password,a?.salt??"00000000000000000000000000000000");
  const valid=!!a&&(a.role==="owner"?!!p&&equal(password,p):!!a.password_hash&&equal(derived,a.password_hash));
  await c.query("BEGIN");
  await c.query("SELECT pg_advisory_xact_lock(360017003)");
  // Recheck identity and credential after hashing, against concurrent reset/disable.
  const current=valid?await c.query("SELECT m.id FROM health_identity.memberships m JOIN health_identity.accounts a ON a.id=m.user_id AND a.active LEFT JOIN health_identity.credentials k ON k.account_id=a.id LEFT JOIN health_identity.staff s ON s.workspace_id=m.workspace_id AND s.user_id=a.id AND s.active WHERE m.workspace_id=$1 AND m.id=$2 AND m.active AND ((m.role='owner' AND a.provider='bootstrap' AND a.provider_subject='simulation-admin') OR (m.role='viewer' AND a.provider='local' AND s.id IS NOT NULL AND k.password_hash=$3))",[workspace,a.id,a.password_hash??null]):null;
  if(current?.rowCount===1){
   token=randomBytes(32).toString("base64url");
   await c.query("INSERT INTO health_identity.sessions(workspace_id,membership_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[workspace,a.id,hashToken(token)]);
   await c.query("DELETE FROM health_identity.login_limits WHERE workspace_id=$1 AND bucket=$2",[workspace,"user:"+user]);
   result=a.role==="owner"?"/":"/employee";
  }
  await c.query("INSERT INTO health_identity.security_events(workspace_id,actor_membership_id,action,detail) VALUES($1,$2,$3,$4)",[workspace,result?a.id:null,result?"login.success":"login.failure",result?"Godkendt login":"Afvist login"]);
  await c.query("COMMIT");
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
 if(result)(await cookies()).set(cookieName,token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict",path:"/",maxAge:3600});
 return result;
}
export async function endSession(){const h=await tokenHash();if(h){const c=await getPool().connect();try{await c.query("BEGIN");const r=await c.query("UPDATE health_identity.sessions SET revoked_at=now() WHERE workspace_id=$1 AND token_hash=$2 AND revoked_at IS NULL RETURNING membership_id",[workspace,h]);if(r.rowCount)await c.query("INSERT INTO health_identity.security_events(workspace_id,actor_membership_id,action) VALUES($1,$2,'logout')",[workspace,r.rows[0].membership_id]);await c.query("COMMIT");}catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}}(await cookies()).delete(cookieName);(await cookies()).delete("health_session");}
async function validSession(){const c=await getPool().connect();try{return (await identity(c))?.role==="owner";}finally{c.release();}}
let pool:pg.Pool|undefined;
function getPool(){if(!pool){for(const k of ["DB_HOST","DB_PORT","DB_NAME","DB_USER","DB_PASSWORD"])if(!process.env[k])throw new Error("Database unconfigured");pool=new pg.Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,ssl:{rejectUnauthorized:true,...(process.env.DB_CA_CERT?{ca:process.env.DB_CA_CERT}:{})},max:2,idleTimeoutMillis:10000,connectionTimeoutMillis:5000,statement_timeout:5000,query_timeout:6000});}return pool;}

async function owner(client:pg.PoolClient){const a=await identity(client);return a?.role==="owner"?a:null;}
export async function getAuthorizedData(){
 if(!await validSession())return null;
 const client=await getPool().connect();
 try {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const m=await owner(client);if(!m){await client.query("ROLLBACK");return null;}
  const patients=await client.query("SELECT id,patient_number,given_name,family_name,extract(year FROM age(current_date,birth_date))::int age,active FROM health_registry.patients WHERE workspace_id=$1 AND synthetic ORDER BY patient_number LIMIT 500",[workspace]);
  const notes=await client.query("SELECT j.patient_id,j.body,j.created_at::text AS recorded,u.name AS unit,o.name AS organization FROM health_clinical.journal_notes j JOIN health_organization.units u ON u.workspace_id=j.workspace_id AND u.id=j.unit_id JOIN health_organization.organizations o ON o.workspace_id=j.workspace_id AND o.id=j.organization_id WHERE j.workspace_id=$1 AND j.patient_id=ANY($2::uuid[]) ORDER BY j.created_at DESC LIMIT 2000",[workspace,patients.rows.map(p=>p.id)]);
  const organizations=await client.query("SELECT o.id,o.name,o.kind,u.id AS unit_id,u.name AS unit_name FROM health_organization.organizations o JOIN health_organization.units u ON u.workspace_id=o.workspace_id AND u.organization_id=o.id WHERE o.workspace_id=$1 ORDER BY o.name,u.name",[workspace]);
  const staff=await client.query("SELECT s.display_name,s.profession,o.name AS organization,s.active FROM health_identity.staff s JOIN health_organization.organizations o ON o.workspace_id=s.workspace_id AND o.id=s.organization_id WHERE s.workspace_id=$1 ORDER BY s.display_name",[workspace]);
  const audit=await client.query("SELECT e.action,p.patient_number,e.created_at::text AS recorded,u.name AS unit FROM health_audit.events e JOIN health_registry.patients p ON p.workspace_id=e.workspace_id AND p.id=e.patient_id JOIN health_organization.units u ON u.workspace_id=e.workspace_id AND u.id=e.unit_id WHERE e.workspace_id=$1 ORDER BY e.created_at DESC LIMIT 100",[workspace]);
  await client.query("COMMIT");
  return {role:String(m.role),patients:patients.rows.map(p=>({id:String(p.patient_number),name:String(p.given_name)+" "+String(p.family_name),age:Number(p.age),context:"Fiktivt patientregister",status:p.active?"Aktiv":"Inaktiv",notes:notes.rows.filter(n=>n.patient_id===p.id).map(n=>({body:String(n.body),recorded:String(n.recorded),unit:String(n.unit),organization:String(n.organization)}))})),organizations:organizations.rows.map(o=>({id:String(o.id),name:String(o.name),kind:String(o.kind),unitId:String(o.unit_id),unitName:String(o.unit_name)})),staff:staff.rows.map(s=>({name:String(s.display_name),profession:String(s.profession),organization:String(s.organization),active:Boolean(s.active)})),audit:audit.rows.map(e=>({action:String(e.action),patient:String(e.patient_number),recorded:String(e.recorded),unit:String(e.unit)}))};
 }catch(e){await client.query("ROLLBACK").catch(()=>{});throw e;}finally{client.release();}
}
export async function mutateCore(input:{kind:"patient"|"note";patientNumber:string;unitId:string;age:number;body:string}){
 if(!await validSession())throw new Error("Access denied");
 const client=await getPool().connect();
 try {
  await client.query("BEGIN");
  const m=await owner(client);if(!m)throw new Error("Access denied");
  const unit=await client.query("SELECT id,organization_id FROM health_organization.units WHERE workspace_id=$1 AND id=$2",[workspace,input.unitId]);if(unit.rowCount!==1)throw new Error("Invalid unit");
  const u=unit.rows[0];let patientId:string,entityId:string,patientNumber:string,action:string;
  if(input.kind==="patient"){
   if(!Number.isInteger(input.age)||input.age<0||input.age>120)throw new Error("Invalid age");
   await client.query("SELECT pg_advisory_xact_lock(360006002)");
   const n=await client.query("SELECT coalesce(max(substring(patient_number from 5)::bigint),0)+1 AS n FROM health_registry.patients WHERE workspace_id=$1",[workspace]);
   const number=String(n.rows[0].n);if(number.length>12)throw new Error("Registry full");patientNumber="SIM-"+number.padStart(6,"0");
   const p=await client.query("INSERT INTO health_registry.patients(workspace_id,patient_number,given_name,family_name,birth_date,sex) VALUES($1,$2,'Testpatient',$3,(current_date-make_interval(years=>$4::int))::date,'unknown') RETURNING id",[workspace,patientNumber,patientNumber,input.age]);
   patientId=p.rows[0].id;entityId=patientId;action="patient.create";
  }else if(input.kind==="note"){
   const body=input.body.trim();if(body.length<1||body.length>4000)throw new Error("Invalid note");
   if(/\b\d{6}[- ]?\d{4}\b/.test(body))throw new Error("Possible CPR number");
   const p=await client.query("SELECT id FROM health_registry.patients WHERE workspace_id=$1 AND patient_number=$2 AND synthetic AND active",[workspace,input.patientNumber]);if(p.rowCount!==1)throw new Error("Invalid patient");
   patientId=p.rows[0].id;patientNumber=input.patientNumber;
   const note=await client.query("INSERT INTO health_clinical.journal_notes(workspace_id,patient_id,organization_id,unit_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[workspace,patientId,u.organization_id,u.id,m.id,body]);entityId=note.rows[0].id;action="journal.create";
  }else throw new Error("Invalid operation");
  await client.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,$3,$4,$5,$6,$7)",[workspace,m.id,action,patientId,entityId,u.organization_id,u.id]);
  await client.query("COMMIT");return patientNumber;
 }catch(e){await client.query("ROLLBACK").catch(()=>{});throw e;}finally{client.release();}
}

const practiceReasons=["Kontrol","Opfølgning","Ny konsultation","Forebyggelse"];
export async function getPracticeData(){
 if(!await validSession())return null;
 const c=await getPool().connect();
 try {
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const m=await owner(c);if(!m){await c.query("ROLLBACK");return null;}
  const patients=await c.query("SELECT patient_number AS number,given_name||' '||family_name AS name FROM health_registry.patients WHERE workspace_id=$1 AND synthetic AND active ORDER BY patient_number LIMIT 500",[workspace]);
  const units=await c.query("SELECT u.id,o.name||' / '||u.name AS name FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND o.kind='practice' ORDER BY o.name,u.name",[workspace]);
  const appointments=await c.query("SELECT a.id,a.unit_id,a.status,a.reason,p.patient_number,p.given_name||' '||p.family_name AS patient,u.name AS unit,o.name AS organization,to_char(a.starts_at AT TIME ZONE 'Europe/Copenhagen','YYYY-MM-DD') AS day,to_char(a.starts_at AT TIME ZONE 'Europe/Copenhagen','HH24:MI') AS start,to_char(a.ends_at AT TIME ZONE 'Europe/Copenhagen','HH24:MI') AS finish,coalesce(j.body,'') AS note FROM health_practice.appointments a JOIN health_registry.patients p ON p.workspace_id=a.workspace_id AND p.id=a.patient_id JOIN health_organization.units u ON u.workspace_id=a.workspace_id AND u.id=a.unit_id JOIN health_organization.organizations o ON o.workspace_id=a.workspace_id AND o.id=a.organization_id LEFT JOIN health_practice.consultations v ON v.workspace_id=a.workspace_id AND v.appointment_id=a.id LEFT JOIN health_clinical.journal_notes j ON j.workspace_id=v.workspace_id AND j.id=v.journal_note_id WHERE a.workspace_id=$1 AND p.synthetic ORDER BY a.starts_at DESC LIMIT 500",[workspace]);
  const date=await c.query("SELECT to_char(now() AT TIME ZONE 'Europe/Copenhagen','YYYY-MM-DD') AS today");
  await c.query("COMMIT");return {patients:patients.rows.map(p=>({number:String(p.number),name:String(p.name)})),units:units.rows.map(u=>({id:String(u.id),name:String(u.name)})),appointments:appointments.rows.map(a=>({id:String(a.id),unitId:String(a.unit_id),status:String(a.status),reason:String(a.reason),number:String(a.patient_number),patient:String(a.patient),unit:String(a.unit),organization:String(a.organization),day:String(a.day),start:String(a.start),finish:String(a.finish),note:String(a.note)})),today:String(date.rows[0].today)};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutatePractice(input:{kind:string;id:string;patient:string;unit:string;day:string;time:string;duration:number;reason:string;body:string}){
 if(!await validSession())throw new Error("Access denied");
 const c=await getPool().connect();
 try {
  await c.query("BEGIN");const m=await owner(c);if(!m)throw new Error("Access denied");
  // Serialize all practice changes; booking overlap is checked in this transaction.
  await c.query("SELECT pg_advisory_xact_lock(360007002)");
  let a:any, action:string;
  if(input.kind==="book"){
   if(!/^\d{4}-\d{2}-\d{2}$/.test(input.day)||!/^\d{2}:\d{2}$/.test(input.time)||![15,30,45,60].includes(input.duration)||!practiceReasons.includes(input.reason))throw new Error("Invalid booking");
   const u=await c.query("SELECT u.id,u.organization_id FROM health_organization.units u JOIN health_organization.organizations o ON o.id=u.organization_id AND o.workspace_id=u.workspace_id WHERE u.workspace_id=$1 AND u.id=$2 AND o.kind='practice'",[workspace,input.unit]);if(u.rowCount!==1)throw new Error("Invalid unit");
   const p=await c.query("SELECT id FROM health_registry.patients WHERE workspace_id=$1 AND patient_number=$2 AND synthetic AND active",[workspace,input.patient]);if(p.rowCount!==1)throw new Error("Invalid patient");
   const local=input.day+" "+input.time;
   const overlap=await c.query("WITH s AS (SELECT $4::text::timestamp AT TIME ZONE 'Europe/Copenhagen' AS t) SELECT to_char(s.t AT TIME ZONE 'Europe/Copenhagen','YYYY-MM-DD HH24:MI')=$4::text AS valid, EXISTS(SELECT 1 FROM health_practice.appointments a WHERE a.workspace_id=$1 AND (a.unit_id=$2 OR a.patient_id=$3) AND a.status<>'cancelled' AND a.starts_at<s.t+make_interval(mins=>$5::int) AND a.ends_at>s.t) AS busy FROM s",[workspace,u.rows[0].id,p.rows[0].id,local,input.duration]);
   if(!overlap.rows[0].valid)throw new Error("Invalid local time");if(overlap.rows[0].busy)throw new Error("Overlap");
   const inserted=await c.query("INSERT INTO health_practice.appointments(workspace_id,patient_id,organization_id,unit_id,created_by,starts_at,ends_at,reason) VALUES($1,$2,$3,$4,$5,$6::timestamp AT TIME ZONE 'Europe/Copenhagen',($6::timestamp AT TIME ZONE 'Europe/Copenhagen')+make_interval(mins=>$7::int),$8) RETURNING *",[workspace,p.rows[0].id,u.rows[0].organization_id,u.rows[0].id,m.id,local,input.duration,input.reason]);a=inserted.rows[0];action="appointment.create";
  }else{
   const r=await c.query("SELECT a.* FROM health_practice.appointments a JOIN health_registry.patients p ON p.workspace_id=a.workspace_id AND p.id=a.patient_id WHERE a.workspace_id=$1 AND a.id=$2 AND p.synthetic AND p.active FOR UPDATE OF a",[workspace,input.id]);if(r.rowCount!==1)throw new Error("Invalid appointment");a=r.rows[0];
   const allowed:Record<string,string[]>={arrive:["booked"],start:["arrived"],complete:["in_progress"],cancel:["booked","arrived"]};if(!allowed[input.kind]?.includes(a.status))throw new Error("Invalid state");
   const status:Record<string,string>={arrive:"arrived",start:"in_progress",complete:"completed",cancel:"cancelled"};
   if(input.kind==="start"){
    await c.query("INSERT INTO health_practice.consultations(workspace_id,appointment_id,patient_id,organization_id,unit_id,author_membership_id) VALUES($1,$2,$3,$4,$5,$6)",[workspace,a.id,a.patient_id,a.organization_id,a.unit_id,m.id]);
   }
   if(input.kind==="complete"){
    const body=input.body.trim();if(body.length<1||body.length>4000||/\b\d{6}[- ]?\d{4}\b/.test(body))throw new Error("Invalid synthetic note");
    const note=await c.query("INSERT INTO health_clinical.journal_notes(workspace_id,patient_id,organization_id,unit_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[workspace,a.patient_id,a.organization_id,a.unit_id,m.id,body]);
    const v=await c.query("UPDATE health_practice.consultations SET completed_at=now(),journal_note_id=$3 WHERE workspace_id=$1 AND appointment_id=$2 AND completed_at IS NULL",[workspace,a.id,note.rows[0].id]);if(v.rowCount!==1)throw new Error("Missing consultation");
    await c.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,'journal.create',$3,$4,$5,$6)",[workspace,m.id,a.patient_id,note.rows[0].id,a.organization_id,a.unit_id]);
   }
   await c.query("UPDATE health_practice.appointments SET status=$3,updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,a.id,status[input.kind]]);action="appointment."+input.kind;
  }
  await c.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,$3,$4,$5,$6,$7)",[workspace,m.id,action,a.patient_id,a.id,a.organization_id,a.unit_id]);
  await c.query("COMMIT");
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getMedicationData(requested:string){
 if(!await validSession())return null;
 const c=await getPool().connect();
 try {
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const m=await owner(c);if(!m){await c.query("ROLLBACK");return null;}
  const patients=await c.query("SELECT id,patient_number AS number,given_name||' '||family_name AS name FROM health_registry.patients WHERE workspace_id=$1 AND synthetic AND active ORDER BY patient_number LIMIT 500",[workspace]);
  const selected=requested?patients.rows.find(p=>p.number===requested):patients.rows[0];
  const products=await c.query("SELECT id,product_code,name,form_label FROM health_medication.products WHERE workspace_id=$1 AND active ORDER BY product_code",[workspace]);
  const units=await c.query("SELECT u.id,o.name||' / '||u.name AS name FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND o.kind IN ('practice','hospital') ORDER BY o.name,u.name",[workspace]);
  const orders=await c.query("SELECT a.id,a.schedule_label,a.status,a.created_at::text AS recorded,p.product_code,p.name,p.form_label,o.name AS organization,u.name AS unit FROM health_medication.orders a JOIN health_medication.products p ON p.workspace_id=a.workspace_id AND p.id=a.product_id JOIN health_organization.organizations o ON o.workspace_id=a.workspace_id AND o.id=a.organization_id JOIN health_organization.units u ON u.workspace_id=a.workspace_id AND u.id=a.unit_id WHERE a.workspace_id=$1 AND a.patient_id=$2 ORDER BY a.created_at DESC LIMIT 500",[workspace,selected?.id??null]);
  const prescriptions=await c.query("SELECT r.id,r.order_id,r.prescription_number,r.status,r.issued_at::text AS recorded,r.replaces_id,p.name FROM health_medication.prescriptions r JOIN health_medication.orders a ON a.workspace_id=r.workspace_id AND a.id=r.order_id JOIN health_medication.products p ON p.workspace_id=a.workspace_id AND p.id=a.product_id WHERE r.workspace_id=$1 AND r.patient_id=$2 ORDER BY r.issued_at DESC LIMIT 500",[workspace,selected?.id??null]);
  const history=await c.query("SELECT action,created_at::text AS recorded FROM health_audit.events WHERE workspace_id=$1 AND patient_id=$2 AND (action LIKE 'medication.%' OR action LIKE 'prescription.%') ORDER BY created_at DESC LIMIT 100",[workspace,selected?.id??null]);
  await c.query("COMMIT");
  return {patients:patients.rows.map(p=>({number:String(p.number),name:String(p.name)})),selected:selected?{number:String(selected.number),name:String(selected.name)}:null,products:products.rows.map(p=>({id:String(p.id),code:String(p.product_code),name:String(p.name),form:String(p.form_label)})),units:units.rows.map(u=>({id:String(u.id),name:String(u.name)})),orders:orders.rows.map(o=>({id:String(o.id),schedule:String(o.schedule_label),status:String(o.status),recorded:String(o.recorded),code:String(o.product_code),name:String(o.name),form:String(o.form_label),organization:String(o.organization),unit:String(o.unit)})),prescriptions:prescriptions.rows.map(r=>({id:String(r.id),orderId:String(r.order_id),number:String(r.prescription_number),status:String(r.status),recorded:String(r.recorded),replaces:r.replaces_id?String(r.replaces_id):null,name:String(r.name)})),history:history.rows.map(e=>({action:String(e.action),recorded:String(e.recorded)}))};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateMedication(input:{kind:string;patient:string;order:string;product:string;unit:string;schedule:string;prescription:string}){
 if(!await validSession())throw new Error("Access denied");
 const c=await getPool().connect();
 try {
  await c.query("BEGIN");const m=await owner(c);if(!m)throw new Error("Access denied");
  await c.query("SELECT pg_advisory_xact_lock(360008002)");
  const p=await c.query("SELECT id FROM health_registry.patients WHERE workspace_id=$1 AND patient_number=$2 AND synthetic AND active",[workspace,input.patient]);if(p.rowCount!==1)throw new Error("Invalid patient");
  const patient=p.rows[0].id;
  const audit=async(action:string,entity:string,o:{organization_id:string;unit_id:string})=>c.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,$3,$4,$5,$6,$7)",[workspace,m.id,action,patient,entity,o.organization_id,o.unit_id]);
  if(input.kind==="create"){
   if(!["SIM-A","SIM-B","SIM-C"].includes(input.schedule))throw new Error("Invalid simulation code");
   const u=await c.query("SELECT u.id,u.organization_id FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND u.id=$2 AND o.kind IN ('practice','hospital')",[workspace,input.unit]);if(u.rowCount!==1)throw new Error("Invalid department");
   const product=await c.query("SELECT id FROM health_medication.products WHERE workspace_id=$1 AND id=$2 AND active",[workspace,input.product]);if(product.rowCount!==1)throw new Error("Invalid product");
   const o=await c.query("INSERT INTO health_medication.orders(workspace_id,patient_id,product_id,organization_id,unit_id,author_membership_id,schedule_label) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,organization_id,unit_id",[workspace,patient,product.rows[0].id,u.rows[0].organization_id,u.rows[0].id,m.id,input.schedule]);await audit("medication.create",o.rows[0].id,o.rows[0]);
  }else{
   const r=await c.query("SELECT a.* FROM health_medication.orders a WHERE a.workspace_id=$1 AND a.id=$2 AND a.patient_id=$3 FOR UPDATE",[workspace,input.order,patient]);if(r.rowCount!==1)throw new Error("Invalid order");const o=r.rows[0];
   if(["pause","resume","stop"].includes(input.kind)){
    const allowed:Record<string,string[]>={pause:["active"],resume:["paused"],stop:["active","paused"]};if(!allowed[input.kind].includes(o.status))throw new Error("Invalid state");
    const states:Record<string,string>={pause:"paused",resume:"active",stop:"stopped"};
    await c.query("UPDATE health_medication.orders SET status=$3,updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,o.id,states[input.kind]]);
    if(input.kind!=="resume"){const cancelled=await c.query("UPDATE health_medication.prescriptions SET status='cancelled',updated_at=now() WHERE workspace_id=$1 AND order_id=$2 AND status='open' RETURNING id",[workspace,o.id]);for(const row of cancelled.rows)await audit("prescription.cancel",row.id,o);}
    await audit("medication."+input.kind,o.id,o);
   }else if(["issue","renew","cancel"].includes(input.kind)){
    let previous:string|null=null;
    if(input.kind!=="issue"){
     const rx=await c.query("SELECT id,status FROM health_medication.prescriptions WHERE workspace_id=$1 AND order_id=$2 AND id=$3 FOR UPDATE",[workspace,o.id,input.prescription]);if(rx.rowCount!==1||rx.rows[0].status!=="open")throw new Error("Invalid prescription");previous=rx.rows[0].id;
    }
    if(input.kind==="cancel"){await c.query("UPDATE health_medication.prescriptions SET status='cancelled',updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,previous]);await audit("prescription.cancel",previous!,o);}
    else{
     if(o.status!=="active")throw new Error("Inactive order");
     if(input.kind==="renew")await c.query("UPDATE health_medication.prescriptions SET status='replaced',updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,previous]);
     const rx=await c.query("INSERT INTO health_medication.prescriptions(workspace_id,order_id,patient_id,organization_id,unit_id,author_membership_id,prescription_number,replaces_id) VALUES($1,$2,$3,$4,$5,$6,'SIM-RX-'||upper(replace(gen_random_uuid()::text,'-','')),$7) RETURNING id",[workspace,o.id,patient,o.organization_id,o.unit_id,m.id,previous]);await audit("prescription."+input.kind,rx.rows[0].id,o);
    }
   }else throw new Error("Invalid operation");
  }
  await c.query("COMMIT");
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getPharmacyData(requested:string,requestedUnit:string){
 if(!await validSession())return null;
 const c=await getPool().connect();
 try {
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  if(!await owner(c)){await c.query("ROLLBACK");return null;}
  const patients=await c.query("SELECT id,patient_number AS number,given_name||' '||family_name AS name FROM health_registry.patients WHERE workspace_id=$1 AND synthetic AND active ORDER BY patient_number LIMIT 500",[workspace]);
  const units=await c.query("SELECT u.id,o.name||' / '||u.name AS name FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND o.kind='pharmacy' ORDER BY o.name,u.name",[workspace]);
  const patient=requested?patients.rows.find(p=>p.number===requested):patients.rows[0],unit=units.rows.find(u=>u.id===requestedUnit)||units.rows[0];
  const inventory=await c.query("SELECT p.id,p.product_code AS code,p.name,i.quantity,i.price_ore FROM health_pharmacy.inventory i JOIN health_medication.products p ON p.workspace_id=i.workspace_id AND p.id=i.product_id WHERE i.workspace_id=$1 AND i.unit_id=$2 ORDER BY p.product_code",[workspace,unit?.id??null]);
  const rx=await c.query("SELECT r.id,r.prescription_number AS number,r.status,p.name,p.product_code AS code,a.status AS order_status,i.quantity,i.price_ore FROM health_medication.prescriptions r JOIN health_medication.orders a ON a.workspace_id=r.workspace_id AND a.id=r.order_id JOIN health_medication.products p ON p.workspace_id=a.workspace_id AND p.id=a.product_id LEFT JOIN health_pharmacy.inventory i ON i.workspace_id=r.workspace_id AND i.unit_id=$3 AND i.product_id=p.id WHERE r.workspace_id=$1 AND r.patient_id=$2 ORDER BY r.issued_at DESC LIMIT 500",[workspace,patient?.id??null,unit?.id??null]);
  const receipts=await c.query("SELECT d.receipt_number AS number,p.name,d.gross_ore,d.subsidy_ore,d.paid_ore,d.payment_method,to_char(d.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_pharmacy.dispensations d JOIN health_medication.products p ON p.workspace_id=d.workspace_id AND p.id=d.product_id WHERE d.workspace_id=$1 AND d.patient_id=$2 ORDER BY d.created_at DESC LIMIT 100",[workspace,patient?.id??null]);
  const ctr=await c.query("SELECT coalesce(sum(gross_ore),0)::text AS gross,coalesce(sum(subsidy_ore),0)::text AS subsidy,coalesce(sum(paid_ore),0)::text AS paid FROM health_pharmacy.dispensations WHERE workspace_id=$1 AND patient_id=$2",[workspace,patient?.id??null]);
  const purchases=await c.query("SELECT a.id,p.name,a.quantity,a.status,a.supplier,to_char(a.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_pharmacy.purchase_orders a JOIN health_medication.products p ON p.workspace_id=a.workspace_id AND p.id=a.product_id WHERE a.workspace_id=$1 AND a.unit_id=$2 ORDER BY a.created_at DESC LIMIT 100",[workspace,unit?.id??null]);
  const movements=await c.query("SELECT p.name,m.delta,m.kind,to_char(m.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_pharmacy.stock_movements m JOIN health_medication.products p ON p.workspace_id=m.workspace_id AND p.id=m.product_id WHERE m.workspace_id=$1 AND m.unit_id=$2 ORDER BY m.created_at DESC LIMIT 100",[workspace,unit?.id??null]);
  await c.query("COMMIT");
  return {patients:patients.rows.map(p=>({number:String(p.number),name:String(p.name)})),units:units.rows.map(u=>({id:String(u.id),name:String(u.name)})),patient:patient?{number:String(patient.number),name:String(patient.name)}:null,unit:unit?{id:String(unit.id),name:String(unit.name)}:null,inventory:inventory.rows,rx:rx.rows,receipts:receipts.rows,ctr:ctr.rows[0],purchases:purchases.rows,movements:movements.rows};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutatePharmacy(input:{kind:string;patient:string;unit:string;rx:string;code:string;quantity:number;purchase:string;payment:string}){
 if(!await validSession())throw new Error("Access denied");
 const c=await getPool().connect();
 try {
  await c.query("BEGIN");const m=await owner(c);if(!m)throw new Error("Access denied");
  // Same lock as medication changes, then pharmacy lock, to avoid pause/dispense races.
  await c.query("SELECT pg_advisory_xact_lock(360008002)");
  await c.query("SELECT pg_advisory_xact_lock(360009002)");
  const u=(await c.query("SELECT u.id,u.organization_id FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND u.id=$2 AND o.kind='pharmacy'",[workspace,input.unit])).rows[0];if(!u)throw new Error("Invalid pharmacy");
  if(input.kind==="dispense"){
   if(!["SIM-kort","SIM-kontant"].includes(input.payment))throw new Error("Invalid payment");
   const rx=(await c.query("SELECT r.id,r.order_id,r.patient_id,a.product_id FROM health_medication.prescriptions r JOIN health_medication.orders a ON a.workspace_id=r.workspace_id AND a.id=r.order_id JOIN health_registry.patients p ON p.workspace_id=r.workspace_id AND p.id=r.patient_id WHERE r.workspace_id=$1 AND r.id=$2 AND p.patient_number=$3 AND p.synthetic AND p.active AND r.status='open' AND a.status='active' FOR UPDATE OF r,a",[workspace,input.rx,input.patient])).rows[0];if(!rx)throw new Error("Invalid prescription");
   const k=[workspace,u.id,rx.product_id];
   const stock=(await c.query("UPDATE health_pharmacy.inventory SET quantity=quantity-1 WHERE workspace_id=$1 AND unit_id=$2 AND product_id=$3 AND quantity>0 RETURNING price_ore",k)).rows[0];if(!stock)throw new Error("Out of stock");
   const d=(await c.query("INSERT INTO health_pharmacy.dispensations(workspace_id,unit_id,product_id,prescription_id,order_id,patient_id,actor_membership_id,receipt_number,gross_ore,subsidy_ore,payment_method) VALUES($1,$2,$3,$4,$5,$6,$7,'SIM-KV-'||upper(replace(gen_random_uuid()::text,'-','')),$8,$9,$10) RETURNING id",[...k,rx.id,rx.order_id,rx.patient_id,m.id,stock.price_ore,Math.floor(stock.price_ore/4),input.payment])).rows[0];
   await c.query("UPDATE health_medication.prescriptions SET status='dispensed',updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,rx.id]);
   await c.query("INSERT INTO health_pharmacy.stock_movements(workspace_id,unit_id,product_id,delta,kind,dispensation_id,actor_membership_id) VALUES($1,$2,$3,-1,'dispense',$4,$5)",[...k,d.id,m.id]);
   await c.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,'prescription.dispense',$3,$4,$5,$6)",[workspace,m.id,rx.patient_id,d.id,u.organization_id,u.id]);
  }else if(input.kind==="order"){
   if(!Number.isInteger(input.quantity)||input.quantity<1||input.quantity>1000||!/^SIM-MED-[0-9]{3}$/.test(input.code))throw new Error("Invalid purchase");
   const i=(await c.query("SELECT i.product_id FROM health_pharmacy.inventory i JOIN health_medication.products p ON p.workspace_id=i.workspace_id AND p.id=i.product_id WHERE i.workspace_id=$1 AND i.unit_id=$2 AND p.product_code=$3 AND p.active",[workspace,u.id,input.code])).rows[0];if(!i)throw new Error("Invalid product");
   await c.query("INSERT INTO health_pharmacy.purchase_orders(workspace_id,unit_id,product_id,quantity,created_by) VALUES($1,$2,$3,$4,$5)",[workspace,u.id,i.product_id,input.quantity,m.id]);
  }else if(input.kind==="receive"){
   const p=(await c.query("UPDATE health_pharmacy.purchase_orders SET status='received',received_at=now() WHERE workspace_id=$1 AND unit_id=$2 AND id=$3 AND status='ordered' RETURNING product_id,quantity,id",[workspace,u.id,input.purchase])).rows[0];if(!p)throw new Error("Invalid purchase");
   const k=[workspace,u.id,p.product_id];
   await c.query("UPDATE health_pharmacy.inventory SET quantity=quantity+$4 WHERE workspace_id=$1 AND unit_id=$2 AND product_id=$3",[...k,p.quantity]);
   await c.query("INSERT INTO health_pharmacy.stock_movements(workspace_id,unit_id,product_id,delta,kind,purchase_id,actor_membership_id) VALUES($1,$2,$3,$4,'receive',$5,$6)",[...k,p.quantity,p.id,m.id]);
  }else throw new Error("Invalid operation");
  await c.query("COMMIT");
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getHospitalData(requested:string){
 if(!await validSession())return null;
 const c=await getPool().connect();
 try {
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  if(!await owner(c)){await c.query("ROLLBACK");return null;}
  const patients=await c.query("SELECT patient_number AS number,given_name||' '||family_name AS name FROM health_registry.patients WHERE workspace_id=$1 AND synthetic AND active ORDER BY patient_number LIMIT 500",[workspace]);
  const beds=await c.query("SELECT b.id,b.code,b.room_label,b.organization_id,u.name AS unit,o.name AS organization,ba.admission_id,p.patient_number,p.given_name||' '||p.family_name AS patient FROM health_hospital.beds b JOIN health_organization.units u ON u.workspace_id=b.workspace_id AND u.id=b.unit_id JOIN health_organization.organizations o ON o.workspace_id=b.workspace_id AND o.id=b.organization_id LEFT JOIN health_hospital.bed_assignments ba ON ba.workspace_id=b.workspace_id AND ba.bed_id=b.id AND ba.ended_at IS NULL LEFT JOIN health_registry.patients p ON p.workspace_id=ba.workspace_id AND p.id=ba.patient_id AND p.synthetic WHERE b.workspace_id=$1 AND b.active ORDER BY o.name,u.name,b.code",[workspace]);
  const admissions=await c.query("SELECT a.id,a.admission_number AS number,a.organization_id,a.status,a.reason,p.patient_number,p.given_name||' '||p.family_name AS patient,to_char(a.admitted_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS admitted,to_char(a.discharged_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS discharged,b.code AS bed,u.name AS unit FROM health_hospital.admissions a JOIN health_registry.patients p ON p.workspace_id=a.workspace_id AND p.id=a.patient_id AND p.synthetic LEFT JOIN health_hospital.bed_assignments ba ON ba.workspace_id=a.workspace_id AND ba.admission_id=a.id AND ba.ended_at IS NULL LEFT JOIN health_hospital.beds b ON b.workspace_id=ba.workspace_id AND b.id=ba.bed_id LEFT JOIN health_organization.units u ON u.workspace_id=ba.workspace_id AND u.id=ba.unit_id WHERE a.workspace_id=$1 ORDER BY (a.status='admitted') DESC,a.admitted_at DESC LIMIT 500",[workspace]);
  const selected=admissions.rows.find(a=>a.id===requested)||admissions.rows[0]||null;
  const documents=await c.query("SELECT d.kind,j.body,u.name AS unit,to_char(d.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_hospital.documents d JOIN health_clinical.journal_notes j ON j.workspace_id=d.workspace_id AND j.id=d.journal_note_id JOIN health_organization.units u ON u.workspace_id=d.workspace_id AND u.id=d.unit_id WHERE d.workspace_id=$1 AND d.admission_id=$2 ORDER BY d.created_at DESC LIMIT 200",[workspace,selected?.id??null]);
  const transfers=await c.query("SELECT b.code,u.name AS unit,to_char(a.started_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS started,to_char(a.ended_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS ended FROM health_hospital.bed_assignments a JOIN health_hospital.beds b ON b.workspace_id=a.workspace_id AND b.id=a.bed_id JOIN health_organization.units u ON u.workspace_id=a.workspace_id AND u.id=a.unit_id WHERE a.workspace_id=$1 AND a.admission_id=$2 ORDER BY a.started_at DESC LIMIT 200",[workspace,selected?.id??null]);
  await c.query("COMMIT");
  return {patients:patients.rows,beds:beds.rows,admissions:admissions.rows,selected,documents:documents.rows,transfers:transfers.rows};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateHospital(input:{kind:string;patient:string;admission:string;bed:string;reason:string;body:string}){
 if(!await validSession())throw new Error("Access denied");
 const c=await getPool().connect();
 try{
  await c.query("BEGIN");const m=await owner(c);if(!m)throw new Error("Access denied");
  await c.query("SELECT pg_advisory_xact_lock(360010002)");
  const freeBed=async()=>{const r=await c.query("SELECT b.* FROM health_hospital.beds b JOIN health_organization.organizations o ON o.workspace_id=b.workspace_id AND o.id=b.organization_id WHERE b.workspace_id=$1 AND b.id=$2 AND b.active AND o.kind='hospital' AND NOT EXISTS(SELECT 1 FROM health_hospital.bed_assignments ba WHERE ba.workspace_id=b.workspace_id AND ba.bed_id=b.id AND ba.ended_at IS NULL) FOR UPDATE OF b",[workspace,input.bed]);if(r.rowCount!==1)throw new Error("Bed unavailable");return r.rows[0];};
  const audit=async(action:string,patient:string,entity:string,organization:string,unit:string)=>c.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,$3,$4,$5,$6,$7)",[workspace,m.id,action,patient,entity,organization,unit]);
  let admissionId:string;
  if(input.kind==="admit"){
   const pending=await c.query("SELECT 1 FROM health_emergency.visits v JOIN health_registry.patients p ON p.workspace_id=v.workspace_id AND p.id=v.patient_id WHERE v.workspace_id=$1 AND p.patient_number=$2 AND v.closed_at IS NULL",[workspace,input.patient]);if(pending.rowCount)throw new Error("Use emergency transfer");
   if(!["Planlagt simulation","Observation","Overflytning"].includes(input.reason))throw new Error("Invalid reason");
   const p=(await c.query("SELECT id FROM health_registry.patients WHERE workspace_id=$1 AND patient_number=$2 AND synthetic AND active",[workspace,input.patient])).rows[0];if(!p)throw new Error("Invalid patient");
   const bed=await freeBed();
   const a=(await c.query("INSERT INTO health_hospital.admissions(workspace_id,patient_id,organization_id,author_membership_id,admission_number,reason) VALUES($1,$2,$3,$4,'SIM-IND-'||upper(replace(gen_random_uuid()::text,'-','')),$5) RETURNING id",[workspace,p.id,bed.organization_id,m.id,input.reason])).rows[0];admissionId=a.id;
   await c.query("INSERT INTO health_hospital.bed_assignments(workspace_id,admission_id,patient_id,organization_id,unit_id,bed_id) VALUES($1,$2,$3,$4,$5,$6)",[workspace,a.id,p.id,bed.organization_id,bed.unit_id,bed.id]);
   await audit("hospital.admit",p.id,a.id,bed.organization_id,bed.unit_id);
  }else{
   const a=(await c.query("SELECT a.*,ba.id AS assignment_id,ba.unit_id,ba.bed_id FROM health_hospital.admissions a JOIN health_hospital.bed_assignments ba ON ba.workspace_id=a.workspace_id AND ba.admission_id=a.id AND ba.ended_at IS NULL JOIN health_registry.patients p ON p.workspace_id=a.workspace_id AND p.id=a.patient_id WHERE a.workspace_id=$1 AND a.id=$2 AND a.status='admitted' AND p.synthetic AND p.active FOR UPDATE OF a,ba",[workspace,input.admission])).rows[0];if(!a)throw new Error("Invalid admission");admissionId=a.id;
   if(input.kind==="transfer"){
    const bed=await freeBed();if(bed.organization_id!==a.organization_id)throw new Error("Cross-hospital transfer not supported");
    await c.query("UPDATE health_hospital.bed_assignments SET ended_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,a.assignment_id]);
    await c.query("INSERT INTO health_hospital.bed_assignments(workspace_id,admission_id,patient_id,organization_id,unit_id,bed_id) VALUES($1,$2,$3,$4,$5,$6)",[workspace,a.id,a.patient_id,a.organization_id,bed.unit_id,bed.id]);
    await audit("hospital.transfer",a.patient_id,a.id,a.organization_id,bed.unit_id);
   }else if(["round","nursing","discharge"].includes(input.kind)){
    const body=input.body.trim();if(body.length<1||body.length>3900||/\b\d{6}[- ]?\d{4}\b/.test(body))throw new Error("Invalid synthetic note");
    const labels:Record<string,string>={round:"SIM-stuegang",nursing:"SIM-sygeplejenotat",discharge:"SIM-epikrise"};
    const note=(await c.query("INSERT INTO health_clinical.journal_notes(workspace_id,patient_id,organization_id,unit_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[workspace,a.patient_id,a.organization_id,a.unit_id,m.id,labels[input.kind]+": "+body])).rows[0];
    const doc=(await c.query("INSERT INTO health_hospital.documents(workspace_id,admission_id,patient_id,organization_id,unit_id,journal_note_id,kind) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",[workspace,a.id,a.patient_id,a.organization_id,a.unit_id,note.id,input.kind])).rows[0];
    await audit("journal.create",a.patient_id,note.id,a.organization_id,a.unit_id);
    await audit("hospital."+input.kind,a.patient_id,doc.id,a.organization_id,a.unit_id);
    if(input.kind==="discharge"){await c.query("UPDATE health_hospital.bed_assignments SET ended_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,a.assignment_id]);await c.query("UPDATE health_hospital.admissions SET status='discharged',discharged_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,a.id]);}
   }else throw new Error("Invalid operation");
  }
  await c.query("COMMIT");return admissionId;
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getEmergencyData(requested:string){
 if(!await validSession())return null;
 const c=await getPool().connect();
 try{
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  if(!await owner(c)){await c.query("ROLLBACK");return null;}
  const patients=await c.query("SELECT p.patient_number AS number,p.given_name||' '||p.family_name AS name FROM health_registry.patients p WHERE p.workspace_id=$1 AND p.synthetic AND p.active AND NOT EXISTS(SELECT 1 FROM health_emergency.visits v WHERE v.workspace_id=p.workspace_id AND v.patient_id=p.id AND v.closed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM health_hospital.admissions a WHERE a.workspace_id=p.workspace_id AND a.patient_id=p.id AND a.status='admitted') ORDER BY p.patient_number LIMIT 500",[workspace]);
  const units=await c.query("SELECT id,name FROM health_organization.units WHERE workspace_id=$1 AND code='SIM-ED' ORDER BY name",[workspace]);
  const rooms=await c.query("SELECT r.id,r.code,r.unit_id,v.id AS visit_id,p.patient_number FROM health_emergency.rooms r LEFT JOIN health_emergency.visits v ON v.workspace_id=r.workspace_id AND v.room_id=r.id LEFT JOIN health_registry.patients p ON p.workspace_id=v.workspace_id AND p.id=v.patient_id AND p.synthetic WHERE r.workspace_id=$1 AND r.active ORDER BY r.code",[workspace]);
  const visits=await c.query("SELECT v.*,p.patient_number,p.given_name||' '||p.family_name AS patient,r.code AS room,to_char(v.arrived_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS arrival,greatest(0,floor(extract(epoch from (coalesce(v.started_at,v.closed_at,now())-v.arrived_at))/60))::int AS wait_minutes FROM health_emergency.visits v JOIN health_registry.patients p ON p.workspace_id=v.workspace_id AND p.id=v.patient_id AND p.synthetic LEFT JOIN health_emergency.rooms r ON r.workspace_id=v.workspace_id AND r.id=v.room_id WHERE v.workspace_id=$1 ORDER BY (v.closed_at IS NULL) DESC,v.priority NULLS LAST,v.arrived_at LIMIT 500",[workspace]);
  const selected=visits.rows.find(v=>v.id===requested)||visits.rows[0]||null;
  const beds=await c.query("SELECT b.id,b.code,b.organization_id,u.name AS unit FROM health_hospital.beds b JOIN health_organization.units u ON u.workspace_id=b.workspace_id AND u.id=b.unit_id WHERE b.workspace_id=$1 AND b.organization_id=$2 AND b.active AND NOT EXISTS(SELECT 1 FROM health_hospital.bed_assignments a WHERE a.workspace_id=b.workspace_id AND a.bed_id=b.id AND a.ended_at IS NULL) ORDER BY u.name,b.code",[workspace,selected?.organization_id??null]);
  const notes=await c.query("SELECT n.kind,j.body,to_char(n.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_emergency.notes n JOIN health_clinical.journal_notes j ON j.workspace_id=n.workspace_id AND j.id=n.journal_note_id WHERE n.workspace_id=$1 AND n.visit_id=$2 ORDER BY n.created_at DESC LIMIT 200",[workspace,selected?.id??null]);
  await c.query("COMMIT");return {patients:patients.rows,units:units.rows,rooms:rooms.rows,visits:visits.rows,selected,beds:beds.rows,notes:notes.rows};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateEmergency(input:{kind:string;patient:string;unit:string;visit:string;mode:string;priority:string;room:string;bed:string;body:string}){
 if(!await validSession())throw new Error("Access denied");
 const c=await getPool().connect();
 try{
  await c.query("BEGIN");const m=await owner(c);if(!m)throw new Error("Access denied");
  // Acquire hospital lock first, including registration, to serialize competing admissions.
  await c.query("SELECT pg_advisory_xact_lock(360010002)");
  await c.query("SELECT pg_advisory_xact_lock(360011002)");
  const audit=async(action:string,patient:string,entity:string,organization:string,unit:string)=>c.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,$3,$4,$5,$6,$7)",[workspace,m.id,action,patient,entity,organization,unit]);
  let id:string;
  if(input.kind==="arrive"){
   if(!["SIM-selvhenvendelse","SIM-ambulance","SIM-henvisning"].includes(input.mode))throw new Error("Invalid mode");
   const u=(await c.query("SELECT id,organization_id FROM health_organization.units WHERE workspace_id=$1 AND id=$2 AND code='SIM-ED'",[workspace,input.unit])).rows[0];if(!u)throw new Error("Invalid unit");
   const p=(await c.query("SELECT p.id FROM health_registry.patients p WHERE p.workspace_id=$1 AND p.patient_number=$2 AND p.synthetic AND p.active AND NOT EXISTS(SELECT 1 FROM health_hospital.admissions a WHERE a.workspace_id=p.workspace_id AND a.patient_id=p.id AND a.status='admitted')",[workspace,input.patient])).rows[0];if(!p)throw new Error("Invalid patient");
   const v=(await c.query("INSERT INTO health_emergency.visits(workspace_id,patient_id,organization_id,unit_id,author_membership_id,visit_number,arrival_mode) VALUES($1,$2,$3,$4,$5,'SIM-AK-'||upper(replace(gen_random_uuid()::text,'-','')),$6) RETURNING id",[workspace,p.id,u.organization_id,u.id,m.id,input.mode])).rows[0];id=v.id;
   await audit("emergency.arrive",p.id,id,u.organization_id,u.id);
  }else{
   const v=(await c.query("SELECT v.* FROM health_emergency.visits v JOIN health_registry.patients p ON p.workspace_id=v.workspace_id AND p.id=v.patient_id AND p.synthetic AND p.active WHERE v.workspace_id=$1 AND v.id=$2 AND v.closed_at IS NULL FOR UPDATE OF v",[workspace,input.visit])).rows[0];if(!v)throw new Error("Invalid visit");id=v.id;
   if(input.kind==="assess"){
    if(!["waiting","assessed"].includes(v.status)||!["SIM-P1","SIM-P2","SIM-P3","SIM-P4"].includes(input.priority))throw new Error("Invalid state");
    await c.query("UPDATE health_emergency.visits SET status='assessed',priority=$3,assessed_at=coalesce(assessed_at,now()) WHERE workspace_id=$1 AND id=$2",[workspace,id,input.priority]);
   }else if(input.kind==="start"){
    if(v.status!=="assessed")throw new Error("Invalid state");
    const room=(await c.query("SELECT id FROM health_emergency.rooms WHERE workspace_id=$1 AND id=$2 AND organization_id=$3 AND unit_id=$4 AND active",[workspace,input.room,v.organization_id,v.unit_id])).rows[0];if(!room)throw new Error("Invalid room");
    await c.query("UPDATE health_emergency.visits SET status='treatment',room_id=$3,started_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,id,room.id]);
   }else if(input.kind==="observe"){
    if(v.status!=="treatment")throw new Error("Invalid state");
    await c.query("UPDATE health_emergency.visits SET status='observation' WHERE workspace_id=$1 AND id=$2",[workspace,id]);
   }else if(["note","discharge","admit"].includes(input.kind)){
    if(!["treatment","observation"].includes(v.status))throw new Error("Invalid state");
    const body=input.body.trim();if(body.length<1||body.length>3900||/\b\d{6}[- ]?\d{4}\b/.test(body))throw new Error("Invalid synthetic note");
    let admission:string|null=null;
    if(input.kind==="admit"){
     const bed=(await c.query("SELECT b.* FROM health_hospital.beds b WHERE b.workspace_id=$1 AND b.id=$2 AND b.organization_id=$3 AND b.active AND NOT EXISTS(SELECT 1 FROM health_hospital.bed_assignments a WHERE a.workspace_id=b.workspace_id AND a.bed_id=b.id AND a.ended_at IS NULL) FOR UPDATE OF b",[workspace,input.bed,v.organization_id])).rows[0];if(!bed)throw new Error("Bed unavailable");
     const a=(await c.query("INSERT INTO health_hospital.admissions(workspace_id,patient_id,organization_id,author_membership_id,admission_number,reason) VALUES($1,$2,$3,$4,'SIM-IND-'||upper(replace(gen_random_uuid()::text,'-','')),'Overflytning') RETURNING id",[workspace,v.patient_id,v.organization_id,m.id])).rows[0];admission=a.id;
     await c.query("INSERT INTO health_hospital.bed_assignments(workspace_id,admission_id,patient_id,organization_id,unit_id,bed_id) VALUES($1,$2,$3,$4,$5,$6)",[workspace,a.id,v.patient_id,bed.organization_id,bed.unit_id,bed.id]);
     await audit("hospital.admit",v.patient_id,a.id,bed.organization_id,bed.unit_id);
    }
    const kind=input.kind==="note"?"observation":input.kind==="admit"?"admitted":"discharged";
    const note=(await c.query("INSERT INTO health_clinical.journal_notes(workspace_id,patient_id,organization_id,unit_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[workspace,v.patient_id,v.organization_id,v.unit_id,m.id,"SIM-akut "+kind+": "+body])).rows[0];
    await c.query("INSERT INTO health_emergency.notes(workspace_id,visit_id,patient_id,organization_id,unit_id,journal_note_id,kind) VALUES($1,$2,$3,$4,$5,$6,$7)",[workspace,id,v.patient_id,v.organization_id,v.unit_id,note.id,kind]);
    await audit("journal.create",v.patient_id,note.id,v.organization_id,v.unit_id);
    if(input.kind!=="note")await c.query("UPDATE health_emergency.visits SET status=$3,closed_at=now(),room_id=null,admission_id=$4 WHERE workspace_id=$1 AND id=$2",[workspace,id,kind,admission]);
   }else throw new Error("Invalid operation");
   await audit("emergency."+input.kind,v.patient_id,id,v.organization_id,v.unit_id);
  }
  await c.query("COMMIT");return id;
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getLaboratoryData(requested:string,requestedPatient:string){
 if(!await validSession())return null;
 const c=await getPool().connect();
 try{
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  if(!await owner(c)){await c.query("ROLLBACK");return null;}
  const patients=await c.query("SELECT patient_number AS number,given_name||' '||family_name AS name FROM health_registry.patients WHERE workspace_id=$1 AND synthetic AND active ORDER BY patient_number LIMIT 500",[workspace]);
  const units=await c.query("SELECT u.id,o.name||' / '||u.name AS name,o.kind FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND o.kind IN ('practice','hospital','laboratory') ORDER BY o.name,u.name",[workspace]);
  const tests=await c.query("SELECT id,code,name,specimen FROM health_laboratory.tests WHERE workspace_id=$1 AND active ORDER BY code",[workspace]);
  const orders=await c.query("SELECT q.id,q.requisition_number AS number,q.status,q.test_id,t.name AS test,t.code,t.specimen,p.patient_number,p.given_name||' '||p.family_name AS patient,u.name AS sender,l.name AS lab,s.barcode,r.value::text AS value,r.source,to_char(q.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS created,to_char(r.validated_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS validated FROM health_laboratory.requisitions q JOIN health_registry.patients p ON p.workspace_id=q.workspace_id AND p.id=q.patient_id AND p.synthetic JOIN health_laboratory.tests t ON t.workspace_id=q.workspace_id AND t.id=q.test_id JOIN health_organization.units u ON u.workspace_id=q.workspace_id AND u.id=q.unit_id JOIN health_organization.units l ON l.workspace_id=q.workspace_id AND l.id=q.lab_unit_id LEFT JOIN health_laboratory.specimens s ON s.workspace_id=q.workspace_id AND s.requisition_id=q.id LEFT JOIN health_laboratory.results r ON r.workspace_id=q.workspace_id AND r.requisition_id=q.id WHERE q.workspace_id=$1 ORDER BY (q.status IN ('ordered','received','analyzed')) DESC,q.created_at DESC LIMIT 500",[workspace]);
  const selected=(requested?orders.rows.find(x=>x.id===requested):requestedPatient?orders.rows.find(x=>x.patient_number===requestedPatient):orders.rows[0])||null;
  const history=await c.query("SELECT t.code,t.name,r.value::text AS value,to_char(r.validated_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_laboratory.results r JOIN health_laboratory.requisitions q ON q.workspace_id=r.workspace_id AND q.id=r.requisition_id JOIN health_laboratory.tests t ON t.workspace_id=q.workspace_id AND t.id=q.test_id JOIN health_registry.patients p ON p.workspace_id=q.workspace_id AND p.id=q.patient_id AND p.synthetic WHERE r.workspace_id=$1 AND p.patient_number=$2 AND q.test_id=$3 AND r.validated_at IS NOT NULL ORDER BY r.validated_at DESC LIMIT 30",[workspace,selected?.patient_number??requestedPatient,selected?.test_id??null]);
  await c.query("COMMIT");return {patients:patients.rows,units:units.rows,tests:tests.rows,orders:orders.rows,selected,history:history.rows,requestedPatient};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateLaboratory(input:{kind:string;patient:string;unit:string;lab:string;test:string;order:string;barcode:string;value:string;source:string}){
 if(!await validSession())throw new Error("Access denied");
 const c=await getPool().connect();
 try{
  await c.query("BEGIN");const m=await owner(c);if(!m)throw new Error("Access denied");
  await c.query("SELECT pg_advisory_xact_lock(360012002)");
  const audit=async(action:string,patient:string,entity:string,organization:string,unit:string)=>c.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,$3,$4,$5,$6,$7)",[workspace,m.id,action,patient,entity,organization,unit]);
  let id:string;
  if(input.kind==="order"){
   const u=(await c.query("SELECT u.id,u.organization_id FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND u.id=$2 AND o.kind IN ('practice','hospital')",[workspace,input.unit])).rows[0];
   const lab=(await c.query("SELECT u.id,u.organization_id FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND u.id=$2 AND o.kind='laboratory'",[workspace,input.lab])).rows[0];
   const p=(await c.query("SELECT id FROM health_registry.patients WHERE workspace_id=$1 AND patient_number=$2 AND synthetic AND active",[workspace,input.patient])).rows[0];
   const t=(await c.query("SELECT id FROM health_laboratory.tests WHERE workspace_id=$1 AND id=$2 AND active",[workspace,input.test])).rows[0];if(!u||!lab||!p||!t)throw new Error("Invalid requisition");
   id=(await c.query("INSERT INTO health_laboratory.requisitions(workspace_id,patient_id,organization_id,unit_id,lab_organization_id,lab_unit_id,author_membership_id,test_id,requisition_number) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'SIM-REQ-'||upper(replace(gen_random_uuid()::text,'-',''))) RETURNING id",[workspace,p.id,u.organization_id,u.id,lab.organization_id,lab.id,m.id,t.id])).rows[0].id;
   await audit("lab.order",p.id,id,u.organization_id,u.id);
  }else{
   const q=(await c.query("SELECT q.*,t.name AS test,t.code FROM health_laboratory.requisitions q JOIN health_laboratory.tests t ON t.workspace_id=q.workspace_id AND t.id=q.test_id JOIN health_registry.patients p ON p.workspace_id=q.workspace_id AND p.id=q.patient_id AND p.synthetic AND p.active WHERE q.workspace_id=$1 AND q.id=$2 FOR UPDATE OF q",[workspace,input.order])).rows[0];if(!q)throw new Error("Invalid requisition");id=q.id;
   const scope=[workspace,id,q.patient_id,q.lab_organization_id,q.lab_unit_id];
   let status:string;
   if(input.kind==="receive"&&q.status==="ordered"){
    await c.query("INSERT INTO health_laboratory.specimens(workspace_id,requisition_id,patient_id,lab_organization_id,lab_unit_id,received_by,barcode) VALUES($1,$2,$3,$4,$5,$6,'SIM-TUBE-'||upper(replace(gen_random_uuid()::text,'-','')))",[...scope,m.id]);status="received";
   }else if(input.kind==="analyze"&&q.status==="received"){
    const s=(await c.query("SELECT id FROM health_laboratory.specimens WHERE workspace_id=$1 AND requisition_id=$2 AND barcode=$3",[workspace,id,input.barcode.trim().toUpperCase()])).rows[0];if(!s)throw new Error("Wrong specimen barcode");
    if(!["manual","simulator"].includes(input.source))throw new Error("Invalid source");
    const value=input.source==="simulator"?(randomBytes(2).readUInt16BE(0)%10001)/100:Number(input.value);
    if(input.source==="manual"&&!/^\d{1,4}(\.\d{1,2})?$/.test(input.value)||!Number.isFinite(value)||value<0||value>9999)throw new Error("Invalid synthetic result");
    await c.query("INSERT INTO health_laboratory.results(workspace_id,requisition_id,patient_id,lab_organization_id,lab_unit_id,specimen_id,analyzed_by,value,source) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[...scope,s.id,m.id,value,input.source]);status="analyzed";
   }else if(input.kind==="validate"&&q.status==="analyzed"){
    const r=(await c.query("SELECT id,value::text AS value FROM health_laboratory.results WHERE workspace_id=$1 AND requisition_id=$2 AND validated_at IS NULL FOR UPDATE",[workspace,id])).rows[0];if(!r)throw new Error("Invalid result");
    const j=(await c.query("INSERT INTO health_clinical.journal_notes(workspace_id,patient_id,organization_id,unit_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[workspace,q.patient_id,q.lab_organization_id,q.lab_unit_id,m.id,"SIM-laboratoriesvar: "+q.test+" ("+q.code+") = "+r.value+" SIM-enhed. Fiktivt resultat uden klinisk betydning."])).rows[0];
    await c.query("UPDATE health_laboratory.results SET validated_at=now(),validated_by=$3,journal_note_id=$4 WHERE workspace_id=$1 AND id=$2",[workspace,r.id,m.id,j.id]);status="validated";
    await audit("journal.create",q.patient_id,j.id,q.lab_organization_id,q.lab_unit_id);
   }else if(input.kind==="cancel"&&q.status==="ordered"){status="cancelled";}
   else throw new Error("Invalid state");
   await c.query("UPDATE health_laboratory.requisitions SET status=$3,updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,id,status]);
   await audit("lab."+input.kind,q.patient_id,id,q.lab_organization_id,q.lab_unit_id);
  }
  await c.query("COMMIT");return id;
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getRadiologyData(requested:string,requestedPatient:string){
 if(!await validSession())return null;
 const c=await getPool().connect();
 try{
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  if(!await owner(c)){await c.query("ROLLBACK");return null;}
  const patients=await c.query("SELECT patient_number AS number,given_name||' '||family_name AS name FROM health_registry.patients WHERE workspace_id=$1 AND synthetic AND active ORDER BY patient_number LIMIT 500",[workspace]);
  const units=await c.query("SELECT u.id,o.name||' / '||u.name AS name FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND o.kind IN ('practice','hospital') ORDER BY o.name,u.name",[workspace]);
  const modalities=await c.query("SELECT m.id,m.code,u.name AS unit FROM health_radiology.modalities m JOIN health_organization.units u ON u.workspace_id=m.workspace_id AND u.id=m.unit_id WHERE m.workspace_id=$1 AND m.active ORDER BY m.code",[workspace]);
  const orders=await c.query("SELECT q.id,q.accession,q.status,q.indication,m.code,p.patient_number,p.given_name||' '||p.family_name AS patient,u.name AS sender,to_char(q.booked_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS booked,s.study_uid,s.phantom_seed,s.frame_count,r.body,to_char(r.validated_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS validated FROM health_radiology.referrals q JOIN health_registry.patients p ON p.workspace_id=q.workspace_id AND p.id=q.patient_id AND p.synthetic JOIN health_radiology.modalities m ON m.workspace_id=q.workspace_id AND m.id=q.modality_id JOIN health_organization.units u ON u.workspace_id=q.workspace_id AND u.id=q.unit_id LEFT JOIN health_radiology.studies s ON s.workspace_id=q.workspace_id AND s.referral_id=q.id LEFT JOIN health_radiology.reports r ON r.workspace_id=q.workspace_id AND r.referral_id=q.id WHERE q.workspace_id=$1 ORDER BY (q.status IN ('referred','booked','acquired','reported')) DESC,q.created_at DESC LIMIT 500",[workspace]);
  const selected=(requested?orders.rows.find(x=>x.id===requested):requestedPatient?orders.rows.find(x=>x.patient_number===requestedPatient):orders.rows[0])||null;
  await c.query("COMMIT");return {patients:patients.rows,units:units.rows,modalities:modalities.rows,orders:orders.rows,selected,requestedPatient};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateRadiology(input:{kind:string;patient:string;unit:string;modality:string;order:string;indication:string;date:string;body:string}){
 if(!await validSession())throw new Error("Access denied");
 const c=await getPool().connect();
 try{
  await c.query("BEGIN");const m=await owner(c);if(!m)throw new Error("Access denied");
  await c.query("SELECT pg_advisory_xact_lock(360013002)");
  const audit=async(action:string,patient:string,entity:string,organization:string,unit:string)=>c.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,$3,$4,$5,$6,$7)",[workspace,m.id,action,patient,entity,organization,unit]);
  let id:string;
  if(input.kind==="refer"){
   if(!["SIM-undersøgelse A","SIM-undersøgelse B","SIM-kontrol"].includes(input.indication))throw new Error("Invalid indication");
   const u=(await c.query("SELECT u.id,u.organization_id FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND u.id=$2 AND o.kind IN ('practice','hospital')",[workspace,input.unit])).rows[0];
   const mod=(await c.query("SELECT * FROM health_radiology.modalities WHERE workspace_id=$1 AND id=$2 AND active",[workspace,input.modality])).rows[0];
   const p=(await c.query("SELECT id FROM health_registry.patients WHERE workspace_id=$1 AND patient_number=$2 AND synthetic AND active",[workspace,input.patient])).rows[0];if(!u||!mod||!p)throw new Error("Invalid referral");
   id=(await c.query("INSERT INTO health_radiology.referrals(workspace_id,patient_id,organization_id,unit_id,rad_organization_id,rad_unit_id,modality_id,author_membership_id,accession,indication) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'SIM-RAD-'||upper(replace(gen_random_uuid()::text,'-','')),$9) RETURNING id",[workspace,p.id,u.organization_id,u.id,mod.organization_id,mod.unit_id,mod.id,m.id,input.indication])).rows[0].id;
   await audit("rad.refer",p.id,id,u.organization_id,u.id);
  }else{
   const q=(await c.query("SELECT q.*,mod.code FROM health_radiology.referrals q JOIN health_radiology.modalities mod ON mod.workspace_id=q.workspace_id AND mod.id=q.modality_id JOIN health_registry.patients p ON p.workspace_id=q.workspace_id AND p.id=q.patient_id AND p.synthetic AND p.active WHERE q.workspace_id=$1 AND q.id=$2 FOR UPDATE OF q",[workspace,input.order])).rows[0];if(!q)throw new Error("Invalid referral");id=q.id;
   const scope=[workspace,id,q.patient_id,q.rad_organization_id,q.rad_unit_id];
   let status:string;
   if(input.kind==="book"&&q.status==="referred"){
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:(00|30)$/.test(input.date))throw new Error("Use half-hour slot");
    const b=await c.query("SELECT to_char(($1::timestamp AT TIME ZONE 'Europe/Copenhagen') AT TIME ZONE 'Europe/Copenhagen','YYYY-MM-DD\"T\"HH24:MI') AS local",[input.date]);if(b.rows[0].local!==input.date)throw new Error("Invalid local time");
    await c.query("UPDATE health_radiology.referrals SET booked_at=$3::timestamp AT TIME ZONE 'Europe/Copenhagen',status='booked',updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,id,input.date]);status="booked";
   }else if(input.kind==="acquire"&&q.status==="booked"){
    const uid="2.25."+BigInt("0x"+randomBytes(16).toString("hex")).toString();
    const seed=1+randomBytes(4).readUInt32BE(0)%999999;
    await c.query("INSERT INTO health_radiology.studies(workspace_id,referral_id,patient_id,rad_organization_id,rad_unit_id,acquired_by,study_uid,phantom_seed,frame_count) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[...scope,m.id,uid,seed,["SIM-CT","SIM-MR"].includes(q.code)?16:4]);status="acquired";
   }else if(input.kind==="report"&&q.status==="acquired"){
    const body=input.body.trim();if(body.length<1||body.length>3900||/\b\d{6}[- ]?\d{4}\b/.test(body))throw new Error("Invalid synthetic report");
    const study=(await c.query("SELECT id FROM health_radiology.studies WHERE workspace_id=$1 AND referral_id=$2",[workspace,id])).rows[0];if(!study)throw new Error("Missing study");
    await c.query("INSERT INTO health_radiology.reports(workspace_id,referral_id,patient_id,rad_organization_id,rad_unit_id,study_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",[...scope,study.id,m.id,body]);status="reported";
   }else if(input.kind==="validate"&&q.status==="reported"){
    const r=(await c.query("SELECT id,body FROM health_radiology.reports WHERE workspace_id=$1 AND referral_id=$2 AND validated_at IS NULL FOR UPDATE",[workspace,id])).rows[0];if(!r)throw new Error("Invalid report");
    const j=(await c.query("INSERT INTO health_clinical.journal_notes(workspace_id,patient_id,organization_id,unit_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[workspace,q.patient_id,q.rad_organization_id,q.rad_unit_id,m.id,"SIM-radiologi "+q.code+": "+r.body])).rows[0];
    await c.query("UPDATE health_radiology.reports SET validated_at=now(),validated_by=$3,journal_note_id=$4 WHERE workspace_id=$1 AND id=$2",[workspace,r.id,m.id,j.id]);status="validated";
    await audit("journal.create",q.patient_id,j.id,q.rad_organization_id,q.rad_unit_id);
   }else if(input.kind==="cancel"&&["referred","booked"].includes(q.status)){status="cancelled";}
   else throw new Error("Invalid state");
   await c.query("UPDATE health_radiology.referrals SET status=$3,updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,id,status]);
   await audit("rad."+input.kind,q.patient_id,id,q.rad_organization_id,q.rad_unit_id);
  }
  await c.query("COMMIT");return id;
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getCareData(requested:string,requestedPatient:string,day:string){
 if(!await validSession())return null;
 const c=await getPool().connect();
 try{
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  if(!await owner(c)){await c.query("ROLLBACK");return null;}
  const patients=await c.query("SELECT patient_number AS number,given_name||' '||family_name AS name FROM health_registry.patients WHERE workspace_id=$1 AND synthetic AND active ORDER BY patient_number LIMIT 500",[workspace]);
  const units=await c.query("SELECT u.id,o.name||' / '||u.name AS name FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND o.kind='municipality' ORDER BY name",[workspace]);
  const cases=await c.query("SELECT k.*,p.patient_number,p.given_name||' '||p.family_name AS patient,u.name AS unit FROM health_homecare.cases k JOIN health_registry.patients p ON p.workspace_id=k.workspace_id AND p.id=k.patient_id AND p.synthetic JOIN health_organization.units u ON u.workspace_id=k.workspace_id AND u.id=k.unit_id WHERE k.workspace_id=$1 ORDER BY p.patient_number LIMIT 500",[workspace]);
  const selected=cases.rows.find(k=>k.id===requested)||cases.rows.find(k=>k.patient_number===requestedPatient)||(!requestedPatient?cases.rows[0]:null)||null;
  const services=await c.query("SELECT id,service_code,minutes,active FROM health_homecare.services WHERE workspace_id=$1 AND case_id=$2 ORDER BY active DESC,created_at DESC",[workspace,selected?.id??null]);
  const routines=await c.query("SELECT period,body FROM health_homecare.routines WHERE workspace_id=$1 AND case_id=$2 ORDER BY CASE period WHEN 'Morgen' THEN 1 WHEN 'Middag' THEN 2 WHEN 'Aften' THEN 3 ELSE 4 END",[workspace,selected?.id??null]);
  const staff=await c.query("SELECT id,display_name FROM health_identity.staff WHERE workspace_id=$1 AND organization_id=$2 AND unit_id=$3 AND active AND profession IN ('care_worker','nurse','care_planner') ORDER BY display_name",[workspace,selected?.organization_id??null,selected?.unit_id??null]);
  const today=(await c.query("SELECT to_char(now() AT TIME ZONE 'Europe/Copenhagen','YYYY-MM-DD') AS day")).rows[0].day;
  const date=/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))?day:today;
  const visits=await c.query("SELECT v.id,v.case_id,v.status,s.service_code,t.display_name AS staff,p.patient_number,p.given_name||' '||p.family_name AS patient,to_char(v.starts_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS start,to_char(v.ends_at AT TIME ZONE 'Europe/Copenhagen','HH24:MI') AS finish,j.body FROM health_homecare.visits v JOIN health_homecare.services s ON s.workspace_id=v.workspace_id AND s.id=v.service_id JOIN health_identity.staff t ON t.workspace_id=v.workspace_id AND t.id=v.staff_id JOIN health_registry.patients p ON p.workspace_id=v.workspace_id AND p.id=v.patient_id AND p.synthetic LEFT JOIN health_clinical.journal_notes j ON j.workspace_id=v.workspace_id AND j.id=v.journal_note_id WHERE v.workspace_id=$1 AND (v.case_id=$2 OR (v.starts_at AT TIME ZONE 'Europe/Copenhagen')::date=$3::date) ORDER BY v.starts_at DESC LIMIT 500",[workspace,selected?.id??null,date]);
  const meds=await c.query("SELECT a.id,p.name,a.schedule_label,a.status FROM health_medication.orders a JOIN health_medication.products p ON p.workspace_id=a.workspace_id AND p.id=a.product_id WHERE a.workspace_id=$1 AND a.patient_id=$2 ORDER BY a.created_at DESC LIMIT 200",[workspace,selected?.patient_id??null]);
  const administrations=await c.query("SELECT a.visit_id,a.order_id,a.outcome,p.name,to_char(a.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_homecare.administrations a JOIN health_medication.orders o ON o.workspace_id=a.workspace_id AND o.id=a.order_id JOIN health_medication.products p ON p.workspace_id=o.workspace_id AND p.id=o.product_id WHERE a.workspace_id=$1 AND a.case_id=$2 ORDER BY a.created_at DESC LIMIT 500",[workspace,selected?.id??null]);
  const handovers=await c.query("SELECT a.id,a.admission_number,p.patient_number,p.given_name||' '||p.family_name AS patient,to_char(a.discharged_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS discharged,h.id AS received,j.body FROM health_hospital.admissions a JOIN health_registry.patients p ON p.workspace_id=a.workspace_id AND p.id=a.patient_id AND p.synthetic LEFT JOIN health_homecare.handovers h ON h.workspace_id=a.workspace_id AND h.admission_id=a.id LEFT JOIN health_hospital.documents d ON d.workspace_id=a.workspace_id AND d.admission_id=a.id AND d.kind='discharge' LEFT JOIN health_clinical.journal_notes j ON j.workspace_id=d.workspace_id AND j.id=d.journal_note_id WHERE a.workspace_id=$1 AND a.status='discharged' ORDER BY a.discharged_at DESC LIMIT 100",[workspace]);
  const notes=await c.query("SELECT j.body,to_char(j.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_clinical.journal_notes j WHERE j.workspace_id=$1 AND j.patient_id=$2 AND j.unit_id=$3 ORDER BY j.created_at DESC LIMIT 100",[workspace,selected?.patient_id??null,selected?.unit_id??null]);
  await c.query("COMMIT");return {patients:patients.rows,units:units.rows,cases:cases.rows,selected,services:services.rows,routines:routines.rows,staff:staff.rows,visits:visits.rows,meds:meds.rows,administrations:administrations.rows,handovers:handovers.rows,notes:notes.rows,date,requestedPatient};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateCare(input:{kind:string;caseId:string;patient:string;unit:string;service:string;code:string;minutes:number;period:string;body:string;staff:string;date:string;visit:string;order:string;outcome:string;admission:string}){
 if(!await validSession())throw new Error("Access denied");
 const c=await getPool().connect();
 try{
  await c.query("BEGIN");const m=await owner(c);if(!m)throw new Error("Access denied");
  await c.query("SELECT pg_advisory_xact_lock(360008002)");
  await c.query("SELECT pg_advisory_xact_lock(360014002)");
  const audit=async(action:string,entity:string,k:any)=>c.query("INSERT INTO health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) VALUES($1,$2,$3,$4,$5,$6,$7)",[workspace,m.id,action,k.patient_id,entity,k.organization_id,k.unit_id]);
  const safeBody=(limit:number)=>{const b=input.body.trim();if(b.length<1||b.length>limit||/\b\d{6}[- ]?\d{4}\b/.test(b))throw new Error("Invalid synthetic text");return b;};
  let k:any;
  if(input.kind==="open"){
   const p=(await c.query("SELECT id FROM health_registry.patients WHERE workspace_id=$1 AND patient_number=$2 AND synthetic AND active",[workspace,input.patient])).rows[0];
   const u=(await c.query("SELECT u.id,u.organization_id FROM health_organization.units u JOIN health_organization.organizations o ON o.id=u.organization_id AND o.workspace_id=u.workspace_id WHERE u.workspace_id=$1 AND u.id=$2 AND o.kind='municipality'",[workspace,input.unit])).rows[0];if(!p||!u)throw new Error("Invalid case");
   k=(await c.query("INSERT INTO health_homecare.cases(workspace_id,patient_id,organization_id,unit_id,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *",[workspace,p.id,u.organization_id,u.id,m.id])).rows[0];await audit("care.open",k.id,k);
  }else{
   k=(await c.query("SELECT k.* FROM health_homecare.cases k JOIN health_registry.patients p ON p.workspace_id=k.workspace_id AND p.id=k.patient_id AND p.synthetic AND p.active WHERE k.workspace_id=$1 AND k.id=$2",[workspace,input.caseId])).rows[0];if(!k)throw new Error("Invalid case");
   const scope=[workspace,k.id,k.patient_id,k.organization_id,k.unit_id];
   let entity:string=k.id;
   if(input.kind==="service"){
    if(!["SIM-personlig pleje","SIM-praktisk hjælp","SIM-sygepleje","SIM-medicingennemgang"].includes(input.code)||![15,30,45,60].includes(input.minutes))throw new Error("Invalid service");
    entity=(await c.query("INSERT INTO health_homecare.services(workspace_id,case_id,patient_id,organization_id,unit_id,service_code,minutes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",[...scope,input.code,input.minutes])).rows[0].id;
   }else if(input.kind==="service_stop"){
    const r=await c.query("UPDATE health_homecare.services SET active=false WHERE workspace_id=$1 AND case_id=$2 AND id=$3 AND active AND NOT EXISTS(SELECT 1 FROM health_homecare.visits v WHERE v.workspace_id=$1 AND v.service_id=$3 AND v.status IN ('planned','started')) RETURNING id",[workspace,k.id,input.service]);if(r.rowCount!==1)throw new Error("Pending visits");entity=r.rows[0].id;
   }else if(input.kind==="routine"){
    if(!["Morgen","Middag","Aften","Nat"].includes(input.period))throw new Error("Invalid period");
    entity=(await c.query("INSERT INTO health_homecare.routines(workspace_id,case_id,patient_id,organization_id,unit_id,period,body) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(workspace_id,case_id,period) DO UPDATE SET body=excluded.body,updated_at=now() RETURNING id",[...scope,input.period,safeBody(2000)])).rows[0].id;
   }else if(input.kind==="plan"){
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input.date))throw new Error("Invalid time");
    const s=(await c.query("SELECT id,minutes FROM health_homecare.services WHERE workspace_id=$1 AND case_id=$2 AND id=$3 AND active",[workspace,k.id,input.service])).rows[0];
    const st=(await c.query("SELECT id FROM health_identity.staff WHERE workspace_id=$1 AND id=$2 AND organization_id=$3 AND unit_id=$4 AND active AND profession IN ('care_worker','nurse','care_planner')",[workspace,input.staff,k.organization_id,k.unit_id])).rows[0];if(!s||!st)throw new Error("Invalid planning");
    const b=(await c.query("WITH x AS (SELECT $4::text::timestamp AT TIME ZONE 'Europe/Copenhagen' AS t) SELECT to_char(x.t AT TIME ZONE 'Europe/Copenhagen','YYYY-MM-DD\"T\"HH24:MI')=$4::text AS valid, EXISTS(SELECT 1 FROM health_homecare.visits v WHERE v.workspace_id=$1 AND (v.staff_id=$2 OR v.patient_id=$3) AND v.status<>'cancelled' AND v.starts_at<x.t+make_interval(mins=>$5::int) AND v.ends_at>x.t) AS busy FROM x",[workspace,st.id,k.patient_id,input.date,s.minutes])).rows[0];if(!b.valid||b.busy)throw new Error("Time unavailable");
    entity=(await c.query("INSERT INTO health_homecare.visits(workspace_id,case_id,patient_id,organization_id,unit_id,service_id,staff_id,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8::timestamp AT TIME ZONE 'Europe/Copenhagen',($8::timestamp AT TIME ZONE 'Europe/Copenhagen')+make_interval(mins=>$9::int)) RETURNING id",[...scope,s.id,st.id,input.date,s.minutes])).rows[0].id;
   }else if(input.kind==="handover"){
    const a=(await c.query("SELECT id FROM health_hospital.admissions WHERE workspace_id=$1 AND id=$2 AND patient_id=$3 AND status='discharged'",[workspace,input.admission,k.patient_id])).rows[0];if(!a)throw new Error("Invalid discharge");
    entity=(await c.query("INSERT INTO health_homecare.handovers(workspace_id,case_id,patient_id,organization_id,unit_id,admission_id,received_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",[...scope,a.id,m.id])).rows[0].id;
   }else if(input.kind==="note"){
    entity=(await c.query("INSERT INTO health_clinical.journal_notes(workspace_id,patient_id,organization_id,unit_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[workspace,k.patient_id,k.organization_id,k.unit_id,m.id,"SIM-omsorgsnotat: "+safeBody(3900)])).rows[0].id;
    await audit("journal.create",entity,k);
   }else{
    const v=(await c.query("SELECT * FROM health_homecare.visits WHERE workspace_id=$1 AND case_id=$2 AND id=$3 FOR UPDATE",[workspace,k.id,input.visit])).rows[0];if(!v)throw new Error("Invalid visit");entity=v.id;
    if(input.kind==="start"&&v.status==="planned"){await c.query("UPDATE health_homecare.visits SET status='started',started_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,v.id]);}
    else if(input.kind==="cancel"&&v.status==="planned"){await c.query("UPDATE health_homecare.visits SET status='cancelled',closed_at=now() WHERE workspace_id=$1 AND id=$2",[workspace,v.id]);}
    else if(input.kind==="complete"&&v.status==="started"){
     const j=(await c.query("INSERT INTO health_clinical.journal_notes(workspace_id,patient_id,organization_id,unit_id,author_membership_id,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[workspace,k.patient_id,k.organization_id,k.unit_id,m.id,"SIM-besøgsnotat: "+safeBody(3900)])).rows[0];
     await c.query("UPDATE health_homecare.visits SET status='completed',closed_at=now(),journal_note_id=$3 WHERE workspace_id=$1 AND id=$2",[workspace,v.id,j.id]);await audit("journal.create",j.id,k);
    }else if(input.kind==="medication"&&v.status==="started"){
     if(!["SIM-registreret","SIM-ikke udført"].includes(input.outcome))throw new Error("Invalid outcome");
     const o=(await c.query("SELECT id FROM health_medication.orders WHERE workspace_id=$1 AND id=$2 AND patient_id=$3 AND status='active'",[workspace,input.order,k.patient_id])).rows[0];if(!o)throw new Error("Inactive order");
     entity=(await c.query("INSERT INTO health_homecare.administrations(workspace_id,case_id,patient_id,organization_id,unit_id,visit_id,order_id,outcome,actor_membership_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id",[...scope,v.id,o.id,input.outcome,m.id])).rows[0].id;
    }else throw new Error("Invalid state");
   }
   await audit("care."+input.kind,entity,k);
  }
  await c.query("COMMIT");return k.id as string;
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getIntegrationData(requested:string,filter:string){
 if(!await validSession())return null;
 const c=await getPool().connect();
 try{
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  if(!await owner(c)){await c.query("ROLLBACK");return null;}
  const gateways=await c.query("SELECT code,label,enabled FROM health_integration.gateways WHERE workspace_id=$1 ORDER BY code",[workspace]);
  const units=await c.query("SELECT u.id,o.name||' / '||u.name AS name,o.kind FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 ORDER BY name",[workspace]);
  const counts=await c.query("SELECT status,count(*)::int n FROM health_integration.messages WHERE workspace_id=$1 GROUP BY status",[workspace]);
  const messages=await c.query("SELECT m.id,m.message_number,m.gateway_code,m.kind,m.status,m.attempts,m.last_error,m.source_entity_id,p.patient_number,s.name AS sender,r.name AS recipient,to_char(m.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS created FROM health_integration.messages m JOIN health_organization.units s ON s.workspace_id=m.workspace_id AND s.id=m.sender_unit_id JOIN health_organization.units r ON r.workspace_id=m.workspace_id AND r.id=m.recipient_unit_id LEFT JOIN health_registry.patients p ON p.workspace_id=m.workspace_id AND p.id=m.patient_id AND p.synthetic WHERE m.workspace_id=$1 AND ($2='' OR m.status=$2) ORDER BY m.created_at DESC LIMIT 200",[workspace,["queued","failed","delivered","acknowledged"].includes(filter)?filter:""]);
  const selected=messages.rows.find(m=>m.id===requested)||messages.rows[0]||null;
  const events=await c.query("SELECT e.id::text,e.action,e.detail,e.gateway_code,m.message_number,to_char(e.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_integration.events e LEFT JOIN health_integration.messages m ON m.workspace_id=e.workspace_id AND m.id=e.message_id WHERE e.workspace_id=$1 ORDER BY e.id DESC LIMIT 100",[workspace]);
  const discharges=await c.query("SELECT a.id,p.patient_number,p.given_name||' '||p.family_name AS patient,a.admission_number FROM health_hospital.admissions a JOIN health_registry.patients p ON p.workspace_id=a.workspace_id AND p.id=a.patient_id AND p.synthetic JOIN health_hospital.documents d ON d.workspace_id=a.workspace_id AND d.admission_id=a.id AND d.kind='discharge' WHERE a.workspace_id=$1 AND a.status='discharged' ORDER BY a.discharged_at DESC LIMIT 100",[workspace]);
  await c.query("COMMIT");return {gateways:gateways.rows,units:units.rows,counts:counts.rows,messages:messages.rows,selected,events:events.rows,discharges:discharges.rows};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateIntegration(input:{kind:string;gateway:string;sender:string;recipient:string;message:string;admission:string}){
 if(!await validSession())throw new Error("Access denied");
 const c=await getPool().connect();
 try{
  await c.query("BEGIN");const m=await owner(c);if(!m)throw new Error("Access denied");
  await c.query("SELECT pg_advisory_xact_lock(360015002)");
  let message=input.message;
  if(["dispatch","retry","acknowledge"].includes(input.kind)){
   await c.query("SELECT health_integration.transition($1,$2,$3,$4)",[workspace,message,m.id,input.kind]);
  }else if(["enable","disable"].includes(input.kind)){
   const r=await c.query("UPDATE health_integration.gateways SET enabled=$3,updated_at=now() WHERE workspace_id=$1 AND code=$2 RETURNING code",[workspace,input.gateway,input.kind==="enable"]);if(r.rowCount!==1)throw new Error("Invalid gateway");
   await c.query("INSERT INTO health_integration.events(workspace_id,gateway_code,actor_membership_id,action,detail) VALUES($1,$2,$3,$4,$5)",[workspace,input.gateway,m.id,input.kind,input.kind==="enable"?"SIM-gateway aktiveret":"SIM-gateway pauseret"]);
  }else if(["test","handover"].includes(input.kind)){
   const recipient=(await c.query("SELECT u.id,u.organization_id,o.kind FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND u.id=$2",[workspace,input.recipient])).rows[0];if(!recipient)throw new Error("Invalid recipient");
   let sender:any,patient:string|null=null,entity:string|null=null,kind="test",gateway=input.gateway;
   if(input.kind==="handover"){
    if(recipient.kind!=="municipality")throw new Error("Invalid municipality");
    const a=(await c.query("SELECT a.id,a.patient_id,a.organization_id,d.unit_id FROM health_hospital.admissions a JOIN health_hospital.documents d ON d.workspace_id=a.workspace_id AND d.admission_id=a.id AND d.kind='discharge' JOIN health_registry.patients p ON p.workspace_id=a.workspace_id AND p.id=a.patient_id AND p.synthetic WHERE a.workspace_id=$1 AND a.id=$2 AND a.status='discharged'",[workspace,input.admission])).rows[0];if(!a)throw new Error("Invalid discharge");
    sender={id:a.unit_id,organization_id:a.organization_id};patient=a.patient_id;entity=a.id;kind="hospital.discharge";gateway="SIM-MEDCOM";
   }else{
    sender=(await c.query("SELECT id,organization_id FROM health_organization.units WHERE workspace_id=$1 AND id=$2",[workspace,input.sender])).rows[0];if(!sender)throw new Error("Invalid sender");
   }
   if(sender.id===recipient.id)throw new Error("Same unit");
   const r=await c.query("INSERT INTO health_integration.messages(workspace_id,gateway_code,kind,patient_id,source_entity_id,sender_organization_id,sender_unit_id,recipient_organization_id,recipient_unit_id,message_number) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'SIM-MSG-'||upper(replace(gen_random_uuid()::text,'-',''))) RETURNING id",[workspace,gateway,kind,patient,entity,sender.organization_id,sender.id,recipient.organization_id,recipient.id]);message=r.rows[0].id;
   await c.query("INSERT INTO health_integration.events(workspace_id,message_id,gateway_code,actor_membership_id,action,detail) VALUES($1,$2,$3,$4,'enqueue',$5)",[workspace,message,gateway,m.id,kind==="test"?"Intern testbesked":"Manuel udskrivningsadvisering"]);
  }else throw new Error("Invalid action");
  await c.query("COMMIT");return message;
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getSimulationData(){
 if(!await validSession())return null;
 const c=await getPool().connect();
 try{
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  if(!await owner(c)){await c.query("ROLLBACK");return null;}
  const clock=(await c.query("SELECT paused,to_char(simulation_time AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS time FROM health_simulation.workspaces WHERE id=$1",[workspace])).rows[0];
  const runs=await c.query("SELECT r.id,r.scenario,r.status,p.patient_number,to_char(r.started_sim AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS started FROM health_simulation.runs r LEFT JOIN health_registry.patients p ON p.workspace_id=r.workspace_id AND p.id=r.patient_id WHERE r.workspace_id=$1 ORDER BY (r.status='active') DESC,r.created_at DESC LIMIT 50",[workspace]);
  const selected=runs.rows[0]??null;
  const jobs=await c.query("SELECT id,ordinal,kind,status,detail,to_char(due_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS due FROM health_simulation.jobs WHERE workspace_id=$1 AND run_id=$2 ORDER BY ordinal",[workspace,selected?.id??null]);
  const events=await c.query("SELECT id::text,action,detail,to_char(sim_time AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS time FROM health_simulation.events WHERE workspace_id=$1 ORDER BY id DESC LIMIT 100",[workspace]);
  const stats=(await c.query("SELECT (SELECT count(*)::int FROM health_registry.patients WHERE workspace_id=$1 AND synthetic) patients,(SELECT count(*)::int FROM health_emergency.visits WHERE workspace_id=$1 AND closed_at IS NULL) emergency,(SELECT count(*)::int FROM health_laboratory.requisitions WHERE workspace_id=$1 AND status IN ('ordered','received','analyzed')) laboratory,(SELECT count(*)::int FROM health_integration.messages WHERE workspace_id=$1 AND status='queued') queued,(SELECT count(*)::int FROM health_integration.messages WHERE workspace_id=$1 AND status='failed') failed",[workspace])).rows[0];
  await c.query("COMMIT");return {clock,runs:runs.rows,selected,jobs:jobs.rows,events:events.rows,stats};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateSimulation(op:string,scenario:string,minutes:number){
 if(!await validSession())throw new Error("Access denied");
 if(!["create","start","pause","advance","cancel"].includes(op)||!Number.isInteger(minutes))throw new Error("Invalid operation");
 const c=await getPool().connect();
 try{
  await c.query("BEGIN");const m=await owner(c);if(!m)throw new Error("Access denied");
  await c.query("SELECT health_simulation.control($1,$2,$3,$4,$5)",[workspace,m.id,op,scenario,minutes]);
  await c.query("COMMIT");
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getAdminData(){
 const c=await getPool().connect();try{await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");if(!await owner(c)){await c.query("ROLLBACK");return null;}
 const staff=await c.query("SELECT s.id,s.display_name,s.profession,s.sim_authorization_id,s.active,u.name AS unit,o.name AS organization,a.provider_subject AS username,a.active AS account_active,m.id AS membership_id FROM health_identity.staff s JOIN health_organization.organizations o ON o.workspace_id=s.workspace_id AND o.id=s.organization_id LEFT JOIN health_organization.units u ON u.workspace_id=s.workspace_id AND u.id=s.unit_id LEFT JOIN health_identity.accounts a ON a.id=s.user_id AND a.provider='local' LEFT JOIN health_identity.memberships m ON m.workspace_id=s.workspace_id AND m.user_id=a.id WHERE s.workspace_id=$1 ORDER BY s.display_name",[workspace]);
 const patients=await c.query("SELECT id,patient_number,given_name||' '||family_name AS name FROM health_registry.patients WHERE workspace_id=$1 AND synthetic AND active ORDER BY patient_number LIMIT 500",[workspace]);
 const grants=await c.query("SELECT g.id,s.display_name,p.patient_number,g.revoked_at IS NOT NULL AS revoked FROM health_identity.access_grants g JOIN health_identity.staff s ON s.workspace_id=g.workspace_id AND s.id=g.staff_id JOIN health_registry.patients p ON p.workspace_id=g.workspace_id AND p.id=g.patient_id WHERE g.workspace_id=$1 ORDER BY g.created_at DESC LIMIT 200",[workspace]);
 const sessions=await c.query("SELECT x.id,a.provider_subject,m.role,to_char(x.expires_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS expires FROM health_identity.sessions x JOIN health_identity.memberships m ON m.workspace_id=x.workspace_id AND m.id=x.membership_id JOIN health_identity.accounts a ON a.id=m.user_id WHERE x.workspace_id=$1 AND x.revoked_at IS NULL AND x.expires_at>now() ORDER BY x.created_at DESC LIMIT 100",[workspace]);
 const units=await c.query("SELECT u.id,u.name,o.name AS organization,o.kind,o.sim_sor_id FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 ORDER BY o.name,u.name",[workspace]);
 const events=await c.query("SELECT e.id::text,e.action,e.detail,s.display_name,p.patient_number,to_char(e.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_identity.security_events e LEFT JOIN health_identity.staff s ON s.workspace_id=e.workspace_id AND s.id=e.staff_id LEFT JOIN health_registry.patients p ON p.workspace_id=e.workspace_id AND p.id=e.patient_id WHERE e.workspace_id=$1 ORDER BY e.id DESC LIMIT 100",[workspace]);
 await c.query("COMMIT");return {staff:staff.rows,patients:patients.rows,grants:grants.rows,sessions:sessions.rows,units:units.rows,events:events.rows};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateAdmin(input:{kind:string;staff:string;username:string;password:string;patient:string;grant:string;session:string;unit:string;profession:string}){
 const c=await getPool().connect();try{await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(360017003)");const m=await owner(c);if(!m)throw new Error("Access denied");
 let staff:string|null=null,patient:string|null=null,action="";
 if(input.kind==="staff"){
  const roles:Record<string,string[]>={practice:["doctor","nurse","secretary"],hospital:["doctor","nurse","secretary"],laboratory:["lab_technician"],radiology:["radiographer","radiologist"],pharmacy:["pharmacist","pharmacy_technician"],municipality:["care_worker","care_planner","nurse"]};
  const u=(await c.query("SELECT u.id,u.organization_id,o.kind FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND u.id=$2",[workspace,input.unit])).rows[0];if(!u||!roles[u.kind]?.includes(input.profession))throw new Error("Invalid role");
  const code=randomBytes(6).toString("hex").toUpperCase();
  staff=(await c.query("INSERT INTO health_identity.staff(workspace_id,organization_id,unit_id,display_name,profession,sim_authorization_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[workspace,u.organization_id,u.id,"Simulationsmedarbejder "+code,input.profession,"SIM-AUTH-"+code])).rows[0].id;
  await c.query("INSERT INTO health_identity.staff_roles(workspace_id,staff_id,role_code) VALUES($1,$2,$3)",[workspace,staff,input.profession]);action="staff.create";
 }else if(input.kind==="revoke_session"){
  const x=await c.query("UPDATE health_identity.sessions SET revoked_at=now() WHERE workspace_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING id",[workspace,input.session]);if(x.rowCount!==1)throw new Error("Invalid session");action="session.revoke";
 }else if(input.kind==="revoke_grant"){
  const x=(await c.query("UPDATE health_identity.access_grants SET revoked_at=now() WHERE workspace_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING staff_id,patient_id",[workspace,input.grant])).rows[0];if(!x)throw new Error("Invalid grant");staff=x.staff_id;patient=x.patient_id;action="grant.revoke";
 }else{
  const s=(await c.query("SELECT s.id,s.user_id,s.active,a.provider,m.id AS membership_id FROM health_identity.staff s LEFT JOIN health_identity.accounts a ON a.id=s.user_id LEFT JOIN health_identity.memberships m ON m.workspace_id=s.workspace_id AND m.user_id=s.user_id WHERE s.workspace_id=$1 AND s.id=$2 FOR UPDATE OF s",[workspace,input.staff])).rows[0];if(!s||!s.active)throw new Error("Invalid staff");staff=s.id;
  if(input.kind==="create"||input.kind==="reset"){
   if(input.password.length<16||input.password.length>128)throw new Error("Invalid password");
   const salt=randomBytes(16).toString("hex"),hash=await passwordHash(input.password,salt);
   if(input.kind==="create"){
    const username=input.username.trim().toLowerCase();if(s.user_id||!/^sim-[a-z0-9][a-z0-9._-]{2,35}$/.test(username))throw new Error("Invalid username");
    const a=(await c.query("INSERT INTO health_identity.accounts(provider,provider_subject) VALUES('local',$1) RETURNING id",[username])).rows[0].id;
    await c.query("INSERT INTO health_identity.credentials(account_id,salt,password_hash) VALUES($1,$2,$3)",[a,salt,hash]);
    await c.query("INSERT INTO health_identity.memberships(workspace_id,user_id,role) VALUES($1,$2,'viewer')",[workspace,a]);
    await c.query("UPDATE health_identity.staff SET user_id=$3 WHERE workspace_id=$1 AND id=$2",[workspace,staff,a]);action="account.create";
   }else{
    if(s.provider!=="local"||!s.membership_id)throw new Error("Invalid account");
    await c.query("UPDATE health_identity.credentials SET salt=$2,password_hash=$3,changed_at=now() WHERE account_id=$1",[s.user_id,salt,hash]);
    await c.query("UPDATE health_identity.sessions SET revoked_at=now() WHERE workspace_id=$1 AND membership_id=$2 AND revoked_at IS NULL",[workspace,s.membership_id]);action="password.reset";
   }
  }else if(["disable","enable"].includes(input.kind)){
   if(s.provider!=="local"||!s.membership_id)throw new Error("Invalid account");
   await c.query("UPDATE health_identity.accounts SET active=$2 WHERE id=$1",[s.user_id,input.kind==="enable"]);
   await c.query("UPDATE health_identity.sessions SET revoked_at=now() WHERE workspace_id=$1 AND membership_id=$2 AND revoked_at IS NULL",[workspace,s.membership_id]);action="account."+input.kind;
  }else if(input.kind==="grant"){
   if(s.provider!=="local"||!s.membership_id)throw new Error("Invalid account");
   const p=(await c.query("SELECT id FROM health_registry.patients WHERE workspace_id=$1 AND id=$2 AND synthetic AND active",[workspace,input.patient])).rows[0];if(!p)throw new Error("Invalid patient");patient=p.id;
   await c.query("INSERT INTO health_identity.access_grants(workspace_id,staff_id,patient_id,granted_by) VALUES($1,$2,$3,$4)",[workspace,staff,patient,m.id]);action="grant.create";
  }else throw new Error("Invalid action");
 }
 await c.query("INSERT INTO health_identity.security_events(workspace_id,actor_membership_id,staff_id,patient_id,action) VALUES($1,$2,$3,$4,$5)",[workspace,m.id,staff,patient,action]);await c.query("COMMIT");
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function getEmployeeData(requested:string){
 const c=await getPool().connect();try{await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ");const a=await identity(c);if(!a||a.role!=="viewer"||!a.staff_id){await c.query("ROLLBACK");return null;}
 const roles=await c.query("SELECT role_code FROM health_identity.staff_roles WHERE workspace_id=$1 AND staff_id=$2 ORDER BY role_code",[workspace,a.staff_id]);
 const units=await c.query("SELECT u.name AS unit,o.name AS organization FROM health_organization.units u JOIN health_organization.organizations o ON o.workspace_id=u.workspace_id AND o.id=u.organization_id WHERE u.workspace_id=$1 AND u.id=$2 AND o.id=$3",[workspace,a.unit_id,a.organization_id]);
 const patients=await c.query("SELECT p.id,p.patient_number,p.given_name||' '||p.family_name AS name FROM health_identity.access_grants g JOIN health_registry.patients p ON p.workspace_id=g.workspace_id AND p.id=g.patient_id AND p.synthetic AND p.active WHERE g.workspace_id=$1 AND g.staff_id=$2 AND g.revoked_at IS NULL ORDER BY p.patient_number LIMIT 500",[workspace,a.staff_id]);
 const selected=patients.rows.find(p=>p.patient_number===requested)??null;
 // Only clinical documentation roles can read notes; pharmacy, secretariat and other roles get assigned patient identifiers only.
 const canRead=roles.rows.some(r=>["doctor","nurse","care_worker","care_planner"].includes(r.role_code));
 let notes:any[]=[];
 if(selected&&canRead){
  notes=(await c.query("SELECT body,to_char(created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_clinical.journal_notes WHERE workspace_id=$1 AND patient_id=$2 AND organization_id=$3 AND unit_id=$4 ORDER BY created_at DESC LIMIT 100",[workspace,selected.id,a.organization_id,a.unit_id])).rows;
  await c.query("INSERT INTO health_identity.security_events(workspace_id,actor_membership_id,staff_id,patient_id,action,detail) VALUES($1,$2,$3,$4,'journal.read','Afgrænset opslag i egen enhed')",[workspace,a.id,a.staff_id,selected.id]);
 }
 await c.query("INSERT INTO health_identity.security_events(workspace_id,actor_membership_id,staff_id,action) VALUES($1,$2,$3,'directory.read')",[workspace,a.id,a.staff_id]);
 await c.query("COMMIT");return {name:a.display_name,roles:roles.rows.map(r=>String(r.role_code)),unit:units.rows[0],patients:patients.rows,selected,notes,canRead};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getWorkspaceRole(){const c=await getPool().connect();try{const a=await identity(c);return a?.role==="owner"?"owner":a?.role==="viewer"?"viewer":null;}finally{c.release();}}

export async function getWorkspaceSnapshot(){
 const c=await getPool().connect();try{await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");const a=await identity(c);if(!a){await c.query("ROLLBACK");return null;}if(a.role!=="owner"){await c.query("COMMIT");return {role:"viewer" as const,patients:[],status:null};}
 const patients=await c.query("SELECT patient_number AS number,given_name||' '||family_name AS name FROM health_registry.patients WHERE workspace_id=$1 AND synthetic AND active ORDER BY patient_number LIMIT 500",[workspace]);
 const status=(await c.query("SELECT (SELECT count(*)::int FROM health_integration.messages WHERE workspace_id=$1 AND status='queued') queued,(SELECT count(*)::int FROM health_integration.messages WHERE workspace_id=$1 AND status='failed') failed,(SELECT count(*)::int FROM health_integration.gateways WHERE workspace_id=$1 AND NOT enabled) paused,(SELECT count(*)::int FROM health_emergency.visits WHERE workspace_id=$1 AND closed_at IS NULL) emergency,(SELECT count(*)::int FROM health_laboratory.requisitions WHERE workspace_id=$1 AND status='analyzed') lab,(SELECT count(*)::int FROM health_radiology.referrals WHERE workspace_id=$1 AND status='reported') radiology,to_char(now() AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI:SS') AS recorded",[workspace])).rows[0];
 await c.query("COMMIT");return {role:"owner" as const,patients:patients.rows.map(p=>({number:String(p.number),name:String(p.name)})),status:{queued:Number(status.queued),failed:Number(status.failed),paused:Number(status.paused),emergency:Number(status.emergency),lab:Number(status.lab),radiology:Number(status.radiology),recorded:String(status.recorded)}};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

export async function getMailData(folder:string,requested:string){
 const c=await getPool().connect();try{await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");const a=await identity(c);if(!a){await c.query("ROLLBACK");return null;}
 const config=(await c.query("SELECT mail_enabled,operation_mode FROM health_identity.system_config WHERE workspace_id=$1",[workspace])).rows[0];if(!config)throw new Error("Missing config");
 const recipients=await c.query("SELECT m.id,coalesce(s.display_name,'Simulationsadministrator') AS name,acc.provider_subject AS username FROM health_identity.memberships m JOIN health_identity.accounts acc ON acc.id=m.user_id LEFT JOIN health_identity.staff s ON s.workspace_id=m.workspace_id AND s.user_id=acc.id AND s.active WHERE m.workspace_id=$1 AND m.id<>$2 AND health_identity.mail_eligible($1,m.id) ORDER BY name",[workspace,a.id]);
 const unread=(await c.query("SELECT count(*)::int n FROM health_identity.internal_mail WHERE workspace_id=$1 AND recipient_id=$2 AND read_at IS NULL",[workspace,a.id])).rows[0].n;
 const messages=await c.query("SELECT b.id,b.subject,b.sender_id,b.recipient_id,coalesce(ss.display_name,sa.provider_subject) AS sender,coalesce(rs.display_name,ra.provider_subject) AS recipient,b.read_at IS NOT NULL AS is_read,to_char(b.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS created FROM health_identity.internal_mail b JOIN health_identity.memberships sm ON sm.workspace_id=b.workspace_id AND sm.id=b.sender_id JOIN health_identity.accounts sa ON sa.id=sm.user_id JOIN health_identity.memberships rm ON rm.workspace_id=b.workspace_id AND rm.id=b.recipient_id JOIN health_identity.accounts ra ON ra.id=rm.user_id LEFT JOIN health_identity.staff ss ON ss.workspace_id=b.workspace_id AND ss.user_id=sa.id LEFT JOIN health_identity.staff rs ON rs.workspace_id=b.workspace_id AND rs.user_id=ra.id WHERE b.workspace_id=$1 AND (CASE WHEN $3='sent' THEN b.sender_id=$2 ELSE b.recipient_id=$2 END) ORDER BY b.created_at DESC LIMIT 200",[workspace,a.id,folder]);
 let selected=null;
 if(messages.rows.some(m=>m.id===requested))selected=(await c.query("SELECT id,subject,body,read_at IS NOT NULL AS is_read,recipient_id=$3 AS incoming FROM health_identity.internal_mail WHERE workspace_id=$1 AND id=$2 AND (sender_id=$3 OR recipient_id=$3)",[workspace,requested,a.id])).rows[0]??null;
 await c.query("COMMIT");return {role:String(a.role),config,recipients:recipients.rows,unread:Number(unread),messages:messages.rows,selected};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateMail(input:{kind:string;recipient:string;subject:string;body:string;message:string}){
 const c=await getPool().connect();try{await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(360017003)");const a=await identity(c);if(!a)throw new Error("Access denied");
 let id=input.message;
 if(input.kind==="send"){if(input.subject.length>100||input.body.length>2000)throw new Error("Invalid length");id=(await c.query("SELECT health_identity.send_internal_mail($1,$2,$3,$4,$5) AS id",[workspace,a.id,input.recipient,input.subject,input.body])).rows[0].id;}
 else if(input.kind==="read"){await c.query("SELECT health_identity.read_internal_mail($1,$2,$3)",[workspace,a.id,id]);}else throw new Error("Invalid operation");
 await c.query("COMMIT");return id;
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function getSystemData(){
 const c=await getPool().connect();try{await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");if(!await owner(c)){await c.query("ROLLBACK");return null;}
 const config=(await c.query("SELECT mail_enabled,operation_mode,to_char(updated_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS updated FROM health_identity.system_config WHERE workspace_id=$1",[workspace])).rows[0];if(!config)throw new Error("Missing config");
 const schemas=await c.query("SELECT schemaname,count(*)::int tables,count(*) FILTER (WHERE rowsecurity)::int rls FROM pg_tables WHERE left(schemaname,7)='health_' GROUP BY schemaname ORDER BY schemaname");
 const stats=(await c.query("SELECT current_setting('server_version') AS version,(SELECT count(*)::int FROM health_identity.internal_mail WHERE workspace_id=$1) mail,(SELECT count(*)::int FROM health_identity.internal_mail WHERE workspace_id=$1 AND read_at IS NULL) unread,(SELECT count(*)::int FROM health_identity.sessions WHERE workspace_id=$1 AND revoked_at IS NULL AND expires_at>now()) sessions",[workspace])).rows[0];
 const events=await c.query("SELECT e.id::text,e.action,a.provider_subject AS actor,to_char(e.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded FROM health_identity.system_events e JOIN health_identity.memberships m ON m.workspace_id=e.workspace_id AND m.id=e.actor_id JOIN health_identity.accounts a ON a.id=m.user_id WHERE e.workspace_id=$1 ORDER BY e.id DESC LIMIT 100",[workspace]);
 await c.query("COMMIT");return {config,schemas:schemas.rows,stats,events:events.rows};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function mutateSystem(enabled:boolean,mode:string){
 if(!["normal","maintenance_notice"].includes(mode))throw new Error("Invalid mode");
 const c=await getPool().connect();try{await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(360017003)");const a=await owner(c);if(!a)throw new Error("Access denied");
 await c.query("SELECT health_identity.set_system_config($1,$2,$3,$4)",[workspace,a.id,enabled,mode]);await c.query("COMMIT");
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}

// Health Core workbench: a bounded register page and one explicitly selected patient.
export async function getCoreWorkbench(input:{patient:string;search:string;inactive:boolean;page:number;note:string;unit:string;journalPage:number}){
 const c=await getPool().connect();
 try{
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
  const actor=await owner(c);if(!actor){await c.query("ROLLBACK");return null;}
  const search=input.search.trim().slice(0,100),note=input.note.trim().slice(0,200);
  const scope=[workspace,search,input.inactive];
  const where="workspace_id=$1 AND synthetic AND ($3::boolean OR active) AND ($2='' OR strpos(lower(given_name||' '||family_name||' '||patient_number),lower($2))>0)";
  const total=Number((await c.query("SELECT count(*)::int AS n FROM health_registry.patients WHERE "+where,scope)).rows[0].n);
  const page=Math.min(Math.max(1,input.page),Math.max(1,Math.ceil(total/50)));
  const columns="id,patient_number,given_name||' '||family_name AS name,extract(year FROM age(current_date,birth_date))::int AS age,active";
  const register=await c.query("SELECT "+columns+" FROM health_registry.patients WHERE "+where+" ORDER BY patient_number,id LIMIT 50 OFFSET $4",[...scope,(page-1)*50]);
  const mapPatient=(p:any)=>({id:String(p.patient_number),name:String(p.name),age:Number(p.age),status:p.active?"Aktiv":"Inaktiv"});
  const selected=input.patient&&/^SIM-[0-9]{6,12}$/.test(input.patient)?(await c.query("SELECT "+columns+" FROM health_registry.patients WHERE workspace_id=$1 AND synthetic AND patient_number=$2",[workspace,input.patient])).rows[0]:null;
  const organizations=await c.query("SELECT o.id,o.name,o.kind,u.id AS unit_id,u.name AS unit_name FROM health_organization.organizations o JOIN health_organization.units u ON u.workspace_id=o.workspace_id AND u.organization_id=o.id WHERE o.workspace_id=$1 ORDER BY o.name,u.name",[workspace]);
  const units=organizations.rows.map(o=>({id:String(o.id),name:String(o.name),kind:String(o.kind),unitId:String(o.unit_id),unitName:String(o.unit_name)}));
  const unit=units.some(u=>u.unitId===input.unit)?input.unit:"";
  let journal:{id:string;body:string;recorded:string;unit:string;organization:string}[]=[],journalTotal=0,allNotes=0,journalPage=1;
  if(selected){
   const filters=[workspace,selected.id,note,unit];
   const joins=" FROM health_clinical.journal_notes j JOIN health_organization.units u ON u.workspace_id=j.workspace_id AND u.id=j.unit_id JOIN health_organization.organizations o ON o.workspace_id=j.workspace_id AND o.id=j.organization_id ";
   const match=" WHERE j.workspace_id=$1 AND j.patient_id=$2 AND ($3='' OR strpos(lower(j.body||' '||u.name||' '||o.name),lower($3))>0) AND ($4='' OR j.unit_id::text=$4)";
   allNotes=Number((await c.query("SELECT count(*)::int AS n FROM health_clinical.journal_notes WHERE workspace_id=$1 AND patient_id=$2",[workspace,selected.id])).rows[0].n);
   journalTotal=Number((await c.query("SELECT count(*)::int AS n"+joins+match,filters)).rows[0].n);
   journalPage=Math.min(Math.max(1,input.journalPage),Math.max(1,Math.ceil(journalTotal/25)));
   const rows=await c.query("SELECT j.id,j.body,to_char(j.created_at AT TIME ZONE 'Europe/Copenhagen','DD-MM-YYYY HH24:MI') AS recorded,u.name AS unit,o.name AS organization"+joins+match+" ORDER BY j.created_at DESC,j.id DESC LIMIT 25 OFFSET $5",[...filters,(journalPage-1)*25]);
   journal=rows.rows.map(n=>({id:String(n.id),body:String(n.body),recorded:String(n.recorded),unit:String(n.unit),organization:String(n.organization)}));
   await c.query("INSERT INTO health_identity.security_events(workspace_id,actor_membership_id,patient_id,action,detail) VALUES($1,$2,$3,'journal.read','Health Core: eksplicit patientopslag')",[workspace,actor.id,selected.id]);
  }
  await c.query("COMMIT");
  return {role:String(actor.role),patients:register.rows.map(mapPatient),current:selected?mapPatient(selected):null,missing:Boolean(input.patient&&!selected),total,page,search,inactive:input.inactive,units,note,unit,journal,journalTotal,allNotes,journalPage};
 }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
