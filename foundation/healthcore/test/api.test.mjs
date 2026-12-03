import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomBytes} from "node:crypto";
import {handle,licenseActive} from "../src/api.mjs";
const token="hc_"+randomBytes(32).toString("base64url"),hash=createHash("sha256").update(token).digest("hex");
const org="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002",prefix="/v1/organizations/";
function fixture({permission=true,active=true,product=true,module=true,expired=false,revoked=false,fail=false}={}){
 const audits=[];
 const store={audits,async transaction(h,fn){if(fail)throw new Error("secret internal database error");if(h!==hash)return fn({principal:null});
 return fn({principal:{productCode:"medica-epj"},organization:async id=>id===org?{id,code:"SIM-HOSP",name:"Testhospital",kind:"hospital",parentId:null,city:"Aalborg",active}:null,hasPermission:async()=>permission,entitlement:async()=>({productActive:true,moduleActive:true,productLicense:product?{startsAt:"2020-01-01",endsAt:expired?"2021-01-01":null,revokedAt:revoked?"2022-01-01":null}:null,moduleLicense:module?{startsAt:"2020-01-01",endsAt:null}:null}),audit:async e=>audits.push(e)});}};
 return store;
}
const req=(url,authorization="Bearer "+token,method="GET")=>({url,authorization,method});
test("health is liveness only",async()=>assert.equal((await handle(req("/healthz",""),fixture())).status,200));
test("missing and invalid credentials rejected",async()=>{for(const t of ["","Bearer hc_"+"A".repeat(43)])assert.equal((await handle(req(prefix+org,t),fixture())).status,401);});
test("authorized org only; audit and no-store",async()=>{const f=fixture(),r=await handle(req(prefix+org),f);assert.equal(r.status,200);assert.equal(r.body.data.id,org);assert.equal(r.headers["cache-control"],"no-store");assert.equal(f.audits[0].decision,"allow");assert.ok(!JSON.stringify(f.audits).includes(token));});
test("other world/unknown org and absent permission denied",async()=>{assert.equal((await handle(req(prefix+other),fixture())).status,404);assert.equal((await handle(req(prefix+org),fixture({permission:false}))).status,404);assert.equal((await handle(req(prefix+org),fixture({active:false}))).status,404);});
test("both licenses required and active",async()=>{const path=prefix+org+"/entitlements/medica-epj/journal";assert.equal((await handle(req(path),fixture())).body.data.allowed,true);for(const opts of [{product:false},{module:false},{expired:true},{revoked:true}])assert.equal((await handle(req(path),fixture(opts))).body.data.allowed,false);});
test("service cannot request another product",async()=>assert.equal((await handle(req(prefix+org+"/entitlements/praxis/journal"),fixture())).status,403));
test("invalid routes and method rejected",async()=>{assert.equal((await handle(req(prefix+"bad"),fixture())).status,400);assert.equal((await handle(req(prefix+org,"Bearer "+token,"POST"),fixture())).status,405);});
test("storage errors fail closed without internal message",async()=>{const r=await handle(req(prefix+org),fixture({fail:true}));assert.equal(r.status,503);assert.ok(!JSON.stringify(r.body).includes("secret"));});
test("future, invalid and ended licenses fail",()=>{const t=Date.parse("2026-01-01");assert.equal(licenseActive({startsAt:"2027-01-01"},t),false);assert.equal(licenseActive({startsAt:"invalid"},t),false);assert.equal(licenseActive({startsAt:"2020-01-01",endsAt:"2026-01-01"},t),false);});
