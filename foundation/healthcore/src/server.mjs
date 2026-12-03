import {createServer} from "node:http";
import pg from "pg";
import {handle} from "./api.mjs";
import {PostgresStore} from "./postgres.mjs";
const {HC_DATABASE_URL,HC_DB_CA,PORT="3000"}=process.env;
if(!HC_DATABASE_URL)throw new Error("HC_DATABASE_URL required; never use legacy DB owner credentials");
const parsed=new URL(HC_DATABASE_URL);
if(parsed.protocol!=="postgres:"&&parsed.protocol!=="postgresql:")throw new Error("Invalid database URL");
if(parsed.search||parsed.hash)throw new Error("Database URL parameters are not accepted");
if(decodeURIComponent(parsed.username)!=="hc_api")throw new Error("Restricted hc_api role required");
const pool=new pg.Pool({connectionString:HC_DATABASE_URL,ssl:{rejectUnauthorized:true,...(HC_DB_CA?{ca:HC_DB_CA}:{})},max:4,connectionTimeoutMillis:5000,statement_timeout:5000});
const store=new PostgresStore(pool);
const server=createServer(async(req,res)=>{
 const result=await handle({method:req.method,url:req.url,authorization:req.headers.authorization},store);
 res.writeHead(result.status,result.headers);res.end(JSON.stringify(result.body));
});
server.requestTimeout=10000;server.headersTimeout=10000;
server.listen(Number(PORT),"127.0.0.1",()=>console.log("HealthCore listening on loopback; configure HTTPS reverse proxy"));
