"use server";
import {mutateEmergency} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function emergencyAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 const kind=get("kind");let visit=get("visit"),result="saved";
 try{if(get("confirmed")!=="yes"||!["arrive","assess","start","observe","note","discharge","admit"].includes(kind))throw new Error("Invalid input");
 visit=await mutateEmergency({kind,patient:get("patient"),unit:get("unit"),visit,mode:get("mode"),priority:get("priority"),room:get("room"),bed:get("bed"),body:get("body")});
 }catch{result="error";}
 for(const p of ["/emergency","/hospital","/"])revalidatePath(p);
 redirect("/emergency?result="+result+"&visit="+encodeURIComponent(visit));
}
