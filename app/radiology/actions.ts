"use server";
import {mutateRadiology} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function radiologyAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 const kind=get("kind");let order=get("order"),result="saved";
 try{if(get("confirmed")!=="yes"||!["refer","book","acquire","report","validate","cancel"].includes(kind))throw new Error("Invalid input");
 order=await mutateRadiology({kind,patient:get("patient"),unit:get("unit"),modality:get("modality"),order,indication:get("indication"),date:get("date"),body:get("body")});
 }catch{result="error";}
 for(const p of ["/radiology","/practice","/hospital","/"])revalidatePath(p);
 redirect("/radiology?result="+result+"&order="+encodeURIComponent(order));
}
