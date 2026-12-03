import { createHash, createHmac, timingSafeEqual, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import pg from "pg";
const workspace="f3600000-0000-4000-8000-000000000001";
const cookieName="health_session";
function secret(){const p=process.env.HEALTH_ADMIN_PASSWORD;return p&&p.length>=32?p:null;}
function key(p:string){return createHmac("sha256",p).update("Funktion360 session v1").digest();}
function equal(a:string,b:string){return timingSafeEqual(createHash("sha256").update(a).digest(),createHash("sha256").update(b).digest());}
export function configured(){return !!secret();}
export function matches(password:string){const p=secret();return !!p&&password.length<=512&&equal(password,p);}
export async function beginSession(){const p=secret();if(!p)throw new Error("Unconfigured");const expires=Math.floor(Date.now()/1000)+3600;const payload=expires+"."+randomBytes(24).toString("base64url");const signature=createHmac("sha256",key(p)).update(payload).digest("base64url");(await cookies()).set(cookieName,payload+"."+signature,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict",path:"/",maxAge:3600});}
export async function endSession(){(await cookies()).delete(cookieName);}
async function validSession(){const p=secret(),token=(await cookies()).get(cookieName)?.value;if(!p||!token||token.length>256)return false;const parts=token.split(".");if(parts.length!==3)return false;const [exp,nonce,sig]=parts;const expiry=Number(exp),now=Math.floor(Date.now()/1000);if(!Number.isSafeInteger(expiry)||expiry<=now||expiry>now+3600||!nonce.match(/^[A-Za-z0-9_-]{32}$/))return false;return equal(sig,createHmac("sha256",key(p)).update(exp+"."+nonce).digest("base64url"));}
let pool:pg.Pool|undefined;
function getPool(){if(!pool){for(const k of ["DB_HOST","DB_PORT","DB_NAME","DB_USER","DB_PASSWORD"])if(!process.env[k])throw new Error("Database unconfigured");pool=new pg.Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,ssl:{rejectUnauthorized:true,...(process.env.DB_CA_CERT?{ca:process.env.DB_CA_CERT}:{})},max:2,idleTimeoutMillis:10000,connectionTimeoutMillis:5000,statement_timeout:5000,query_timeout:6000});}return pool;}

async function owner(client:pg.PoolClient){const r=await client.query("SELECT m.id,m.role FROM health_identity.accounts a JOIN health_identity.memberships m ON m.user_id=a.id WHERE a.provider='bootstrap' AND a.provider_subject='simulation-admin' AND a.active AND m.active AND m.workspace_id=$1 AND m.role='owner'",[workspace]);return r.rowCount===1?r.rows[0]:null;}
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
