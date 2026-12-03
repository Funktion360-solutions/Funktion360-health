// Pool must be a pg.Pool configured with verified TLS and a restricted hc_api role.
// No caller-provided world ID is trusted.
export class PostgresStore{
 constructor(pool){this.pool=pool;}
 async transaction(hash,callback){
  const c=await this.pool.connect();
  try{
   await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
   const r=await c.query("SELECT * FROM hc.authenticate_service($1)",[hash]);
   const p=r.rows[0];
   if(!p){const result=await callback({principal:null});await c.query("COMMIT");return result;}
   await c.query("SELECT set_config('hc.world',$1,true)",[p.world_id]);
   const world=p.world_id,client=p.client_id;
   const principal={worldId:world,clientId:client,productCode:p.product_code};
   const tx={principal,
    async organization(id){const r=await c.query("SELECT id,code,name,kind,parent_id AS \"parentId\",city,active FROM hc.organizations WHERE world_id=$1 AND id=$2",[world,id]);return r.rows[0]??null;},
    async hasPermission(id,permission){const r=await c.query("SELECT 1 FROM hc.service_grants WHERE world_id=$1 AND client_id=$2 AND organization_id=$3 AND permission=$4",[world,client,id,permission]);return r.rowCount===1;},
    async entitlement(id,product,module){const r=await c.query("SELECT p.active AS pa,m.active AS ma,l.starts_at AS ps,l.ends_at AS pe,l.revoked_at AS pr,x.starts_at AS ms,x.ends_at AS me,x.revoked_at AS mr FROM hc.products p JOIN hc.modules m ON m.product_code=p.code JOIN hc.product_licenses l ON l.product_code=p.code AND l.world_id=$1 AND l.organization_id=$2 JOIN hc.module_licenses x ON x.world_id=l.world_id AND x.organization_id=l.organization_id AND x.product_code=l.product_code AND x.module_code=m.code WHERE p.code=$3 AND m.code=$4",[world,id,product,module]);const a=r.rows[0];return a?{productActive:a.pa,moduleActive:a.ma,productLicense:{startsAt:a.ps,endsAt:a.pe,revokedAt:a.pr},moduleLicense:{startsAt:a.ms,endsAt:a.me,revokedAt:a.mr}}:null;},
    async audit(e){await c.query("INSERT INTO hc.audit_events(world_id,client_id,organization_id,action,decision,request_id) VALUES($1,$2,$3,$4,$5,$6)",[world,client,e.orgId,e.action,e.decision,e.requestId]);}
   };
   const result=await callback(tx);await c.query("COMMIT");return result;
  }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
 }
}
