import type {ProgramId} from "./programs";
export type Frame={id:ProgramId;x:number;y:number;w:number;h:number;z:number;minimized:boolean;maximized:boolean;reload:number};
export type Bounds={w:number;h:number};
export const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
export function constrain(f:Frame,b:Bounds):Frame{
 const w=clamp(f.w,Math.min(420,b.w),b.w),h=clamp(f.h,Math.min(280,b.h),b.h);
 return {...f,w,h,x:clamp(f.x,0,Math.max(0,b.w-w)),y:clamp(f.y,0,Math.max(0,b.h-h))};
}
export function topZ(frames:Frame[]){return Math.max(0,...frames.map(f=>f.z))+1}
export function raise(frames:Frame[],id:ProgramId){return frames.map(f=>f.id===id?{...f,z:topZ(frames),minimized:false}:f)}
export function launch(frames:Frame[],id:ProgramId,b:Bounds):Frame[]{
 if(frames.some(f=>f.id===id))return raise(frames,id);
 const offset=(frames.length%5)*25;
 return [...frames,constrain({id,x:110+offset,y:30+offset,w:Math.min(1100,b.w-140),h:Math.min(780,b.h-65),z:topZ(frames),minimized:false,maximized:false,reload:0},b)];
}
export function activeFrame(frames:Frame[]){return frames.filter(f=>!f.minimized).reduce<Frame|undefined>((best,f)=>!best||f.z>best.z?f:best,undefined)}
