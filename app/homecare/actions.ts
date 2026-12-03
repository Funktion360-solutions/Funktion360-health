"use server";
import {mutateCare} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function careAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 const kind=get("kind");let caseId=get("caseId"),result="saved";
 try{if(get("confirmed")!=="yes"||!["open","service","service_stop","routine","plan","start","cancel","complete","medication","handover","note"].includes(kind))throw new Error("Invalid input");
 caseId=await mutateCare({kind,caseId,patient:get("patient"),unit:get("unit"),service:get("service"),code:get("code"),minutes:Number(get("minutes")),period:get("period"),body:get("body"),staff:get("staff"),date:get("date"),visit:get("visit"),order:get("order"),outcome:get("outcome"),admission:get("admission")});
 }catch{result="error";}
 for(const p of ["/homecare","/hospital","/"])revalidatePath(p);
 redirect("/homecare?result="+result+"&caseId="+encodeURIComponent(caseId));
}
