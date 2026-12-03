"use server";
import {mutateSimulation} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function simulationAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 let result="saved";
 try{if(get("confirmed")!=="yes")throw new Error("Confirmation required");await mutateSimulation(get("kind"),get("scenario"),Number(get("minutes")));}catch{result="error";}
 for(const p of ["/simulation","/integration","/emergency","/laboratory","/"])revalidatePath(p);
 redirect("/simulation?result="+result);
}
