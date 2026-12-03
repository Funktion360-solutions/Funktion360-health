"use server";
import {mutateLaboratory} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function laboratoryAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 const kind=get("kind");let order=get("order"),result="saved";
 try{if(get("confirmed")!=="yes"||!["order","receive","analyze","validate","cancel"].includes(kind))throw new Error("Invalid input");
 order=await mutateLaboratory({kind,patient:get("patient"),unit:get("unit"),lab:get("lab"),test:get("test"),order,barcode:get("barcode"),value:get("value"),source:get("source")});
 }catch{result="error";}
 for(const p of ["/laboratory","/practice","/hospital","/"])revalidatePath(p);
 redirect("/laboratory?result="+result+"&order="+encodeURIComponent(order));
}
