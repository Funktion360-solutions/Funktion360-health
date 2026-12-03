"use server";
import {mutateHospital} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function hospitalAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:"";};
 const kind=get("kind");let admission=get("admission"),result="saved";
 try{if(get("confirmed")!=="yes"||!["admit","transfer","round","nursing","discharge"].includes(kind))throw new Error("Invalid input");
 admission=await mutateHospital({kind,patient:get("patient"),admission,bed:get("bed"),reason:get("reason"),body:get("body")});
 }catch{result="error";}
 revalidatePath("/hospital");revalidatePath("/");
 redirect("/hospital?result="+result+"&admission="+encodeURIComponent(admission));
}
