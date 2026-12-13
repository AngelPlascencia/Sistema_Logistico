export type RouteDetail={path:string;query:URLSearchParams;changed:boolean;reason?:string};
export function runUI(task:()=>unknown){const report=async(error:unknown)=>{const {toast}=await import('../ui/toast');toast(error instanceof Error?error.message:'No se pudo abrir la sección.','error');};try{void Promise.resolve(task()).catch(report);}catch(error){void report(error);}}
export function onRoute(handler:(route:RouteDetail)=>unknown){document.addEventListener('alfaro:route',event=>{runUI(()=>handler((event as CustomEvent<RouteDetail>).detail));});}
