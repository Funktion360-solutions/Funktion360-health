export interface Organization {id:string;code:string;name:string;kind:string;parentId:string|null;city:string|null}
export interface Entitlement {organizationId:string;productCode:string;moduleCode:string;allowed:boolean}
export class HealthCoreError extends Error {status:number;code:string;requestId:string|null}
export class HealthCoreClient {
 constructor(options:{baseUrl:string;serviceToken:string;fetchImpl?:typeof fetch});
 getOrganization(id:string):Promise<Organization>;
 getEntitlement(id:string,product:string,module:string):Promise<Entitlement>;
}
