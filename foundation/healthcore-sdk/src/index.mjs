// Server-only SDK. Do not ship service credentials to browsers.
export class HealthCoreError extends Error{
 constructor(status,code,requestId){super(code);this.name="HealthCoreError";this.status=status;this.code=code;this.requestId=requestId;}
}
export class HealthCoreClient{
 #base;#token;#fetch;
 constructor({baseUrl,serviceToken,fetchImpl=globalThis.fetch}){
  const u=new URL(baseUrl);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.pathname!=="/")throw new Error("HTTPS origin required");
  if(!/^hc_[A-Za-z0-9_-]{43}$/.test(serviceToken))throw new Error("Invalid service credential");
  this.#base=u.origin;this.#token=serviceToken;this.#fetch=fetchImpl;
 }
 async #get(path){
  const response=await this.#fetch(this.#base+path,{method:"GET",headers:{authorization:"Bearer "+this.#token,accept:"application/json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
  let body;try{body=await response.json();}catch{throw new HealthCoreError(response.status,"INVALID_RESPONSE",response.headers.get("x-request-id"));}
  if(!response.ok)throw new HealthCoreError(response.status,body?.error?.code??"HTTP_ERROR",body?.error?.requestId??null);
  if(!body?.data||typeof body.data!=="object")throw new HealthCoreError(response.status,"INVALID_RESPONSE",null);
  return body.data;
 }
 getOrganization(id){return this.#get("/v1/organizations/"+encodeURIComponent(id));}
 getEntitlement(id,product,module){return this.#get("/v1/organizations/"+encodeURIComponent(id)+"/entitlements/"+encodeURIComponent(product)+"/"+encodeURIComponent(module));}
}
