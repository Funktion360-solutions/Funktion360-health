import {programs,type ProgramId} from "./programs";
import type {Frame} from "./window-model";
export type Layout=Pick<Frame,"x"|"y"|"w"|"h"|"maximized">;
export type Preferences={favorites:ProgramId[];recent:ProgramId[];layout:Partial<Record<ProgramId,Layout>>;wallpaper:"blue"|"graphite"};
export const defaults:Preferences={favorites:["core","hospital","medication","laboratory"],recent:[],layout:{},wallpaper:"blue"};
const ids=new Set<string>(programs.map(p=>p.id));
export function parsePreferences(raw:string|null):Preferences{
 try{const p=JSON.parse(raw??"null");if(!p||typeof p!=="object")return defaults;
 const list=(v:unknown,fallback:ProgramId[])=>Array.isArray(v)?[...new Set(v.filter((x):x is ProgramId=>typeof x==="string"&&ids.has(x)))].slice(0,12):fallback;
 const layout:Preferences["layout"]={};
 for(const program of programs){const v=p.layout?.[program.id];if(v&&["x","y","w","h"].every(k=>typeof v[k]==="number"&&Number.isFinite(v[k])&&Math.abs(v[k])<=10000)&&v.w>0&&v.h>0)layout[program.id]={x:v.x,y:v.y,w:v.w,h:v.h,maximized:v.maximized===true};}
 return {favorites:list(p.favorites,defaults.favorites),recent:list(p.recent,[]).slice(0,6),layout,wallpaper:p.wallpaper==="graphite"?"graphite":"blue"};
 }catch{return defaults;}
}
export const contextPrograms=new Set<ProgramId>(["core","medication","pharmacy","laboratory","radiology","homecare"]);
export function programUrl(id:ProgramId,patient:string){const p=programs.find(p=>p.id===id)!;return contextPrograms.has(id)&&/^SIM-\d{6,12}$/.test(patient)?p.path+"?patient="+encodeURIComponent(patient):p.path;}
