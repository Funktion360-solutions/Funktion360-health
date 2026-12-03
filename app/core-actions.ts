"use server";
import {mutateCore,getAuthorizedData} from "./lib/access";
export async function saveCore(form:{kind:"patient"|"note";patientNumber:string;unitId:string;age:number;body:string;confirmed:boolean}){
 if(!form||form.confirmed!==true||!["patient","note"].includes(form.kind)||typeof form.patientNumber!=="string"||typeof form.unitId!=="string"||typeof form.body!=="string"||form.body.length>4000||typeof form.age!=="number")return {ok:false as const,message:"Ugyldige oplysninger."};
 let patientNumber:string;
 try{patientNumber=await mutateCore(form);}catch{return {ok:false as const,message:"Kunne ikke gemme. Kontrollér session, afdeling og syntetiske oplysninger."};}
 try{const data=await getAuthorizedData();if(data)return {ok:true as const,patientNumber,data};}catch{}
 return {ok:false as const,message:"Registreringen er gemt, men visningen kunne ikke opdateres. Genindlæs siden før et nyt forsøg."};
}
