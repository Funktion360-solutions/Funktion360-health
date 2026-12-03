import {createHash,randomUUID} from "node:crypto";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE=/^[a-z][a-z0-9-]{1,39}$/;
const reply=(status,body,id)=>({status,headers:{"content-type":"application/json","cache-control":"no-store","x-request-id":id},body});
export function licenseActive(license,now=Date.now()){
 if(!license||license.revokedAt)return false;
 const start=Date.parse(license.startsAt),end=license.endsAt==null?Infinity:Date.parse(license.endsAt);
 return Number.isFinite(start)&&start<=now&&end>now;
}
// store.transaction(hash, callback) must authenticate, pin world, and execute all reads
// and the decision audit in one transaction. Raw tokens never reach the store.
export async function handle(request,store){
 const id=randomUUID();
 const send=(status,body)=>reply(status,body,id);
 const error=(status,code)=>send(status,{error:{code,requestId:id}});
 let url;try{url=new URL(request.url,"http://localhost");}catch{return error(400,"INVALID_REQUEST");}
 if(request.method!=="GET")return error(405,"METHOD_NOT_ALLOWED");
 if(url.pathname==="/healthz")return send(200,{status:"ok",service:"healthcore",stage:"foundation"});
 const route=url.pathname.match(/^\/v1\/organizations\/([^/]+)(?:\/entitlements\/([^/]+)\/([^/]+))?$/);
 if(!route)return error(404,"NOT_FOUND");
 const [,orgId,product,module]=route;
 if(!UUID.test(orgId)||(product&&(!CODE.test(product)||!CODE.test(module))))return error(400,"INVALID_IDENTIFIER");
 const auth=request.authorization??"";
 if(typeof auth!=="string"||!/^Bearer hc_[A-Za-z0-9_-]{43}$/.test(auth))return error(401,"UNAUTHENTICATED");
 try{
 const tokenHash=createHash("sha256").update(auth.slice(7)).digest("hex");
 const result=await store.transaction(tokenHash,async tx=>{
  const principal=tx.principal;
  if(!principal)return error(401,"UNAUTHENTICATED");
  const org=await tx.organization(orgId);
  const permission=product?"entitlement.read":"organization.read";
  const granted=org?.active&&await tx.hasPermission(orgId,permission);
  if(!granted){await tx.audit({orgId:org?.id??null,action:permission,decision:"deny",requestId:id});return error(404,"NOT_FOUND");}
  if(!product){await tx.audit({orgId,action:permission,decision:"allow",requestId:id});return send(200,{data:{id:org.id,code:org.code,name:org.name,kind:org.kind,parentId:org.parentId,city:org.city}});}
  if(product!==principal.productCode){await tx.audit({orgId,action:permission,decision:"deny",requestId:id});return error(403,"PRODUCT_MISMATCH");}
  const license=await tx.entitlement(orgId,product,module);
  const allowed=Boolean(license?.productActive&&license?.moduleActive&&licenseActive(license.productLicense)&&licenseActive(license.moduleLicense));
  await tx.audit({orgId,action:permission,decision:allowed?"allow":"deny",requestId:id});
  return send(200,{data:{organizationId:orgId,productCode:product,moduleCode:module,allowed}});
 });
 return result;
 }catch{return error(503,"SERVICE_UNAVAILABLE");}
}
