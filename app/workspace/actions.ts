"use server";
import {getWorkspaceSnapshot} from "../lib/access";
export async function refreshWorkspace(){try{const d=await getWorkspaceSnapshot();return d?.role==="owner"&&d.status?{patients:d.patients,status:d.status}:null}catch{return null}}
