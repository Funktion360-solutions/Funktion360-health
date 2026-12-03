"use server";
import {mutateIntegration} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function integrationAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 const kind=get("kind");let message=get("message"),result="saved";
 try{if(get("confirmed")!=="yes"||!["test","handover","dispatch","retry","acknowledge","enable","disable"].includes(kind))throw new Error("Invalid input");
 message=await mutateIntegration({kind,gateway:get("gateway"),sender:get("sender"),recipient:get("recipient"),message,admission:get("admission")});
 }catch{result="error";}
 revalidatePath("/integration");redirect("/integration?result="+result+"&message="+encodeURIComponent(message));
}
