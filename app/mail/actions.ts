"use server";
import {mutateMail} from "../lib/access";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
export async function mailAction(form:FormData){
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v:""};const kind=get("kind");let message=get("message"),result="saved";
 try{if(kind==="send"&&get("confirmed")!=="yes")throw new Error("Confirm simulation");message=await mutateMail({kind,recipient:get("recipient"),subject:get("subject"),body:get("body"),message})}catch{result="error";}
 revalidatePath("/mail");redirect("/mail?folder="+(kind==="send"?"sent":"inbox")+"&result="+result+"&message="+encodeURIComponent(message));
}
