import type { User } from '../types';
export const routes={
 '/inicio':{module:'dashboard',title:'Resumen'},
 '/operacion/nueva':{module:'operacion',title:'Nueva entrada'},
 '/operacion/unidades':{module:'operacion',title:'Unidades'},
 '/operacion/carga':{module:'operacion',title:'Carga a buque'},
 '/inventario':{module:'inventario',title:'Inventario y reportes'},
 '/sistema/catalogos':{module:'sistema',title:'Catálogos'},
 '/sistema/movimientos':{module:'sistema',title:'Movimientos'},
 '/sistema/importaciones':{module:'sistema',title:'Importaciones'},
 '/sistema/usuarios':{module:'sistema',title:'Usuarios'},
 '/sistema/sistema':{module:'sistema',title:'Ajustes'},
} as const;
export type AppRoute=keyof typeof routes;
export function allowedRoute(path:AppRoute,user:User|null):boolean{
 if(!user||!Object.hasOwn(routes,path))return false;
 const simple=user.simplified,task=(name:string)=>!simple||!!user.permissions?.includes(name),write=['ADMIN','SUPERVISOR','OPERADOR'].includes(user.role);
 if(path==='/operacion/nueva')return task('recepcion')||task('bascula');
 if(path==='/operacion/carga')return write&&task('carga');
 if(path==='/operacion/unidades')return task('recepcion')||task('bascula');
 if(path==='/sistema/movimientos')return !simple||task('recepcion')||task('carga');
 if(path==='/sistema/importaciones')return user.role==='ADMIN'||write&&task('bascula');
 if(path==='/sistema/sistema')return true; // Non-admin only gets local device tools.
 if(simple)return false;
 if(path==='/sistema/catalogos')return ['ADMIN','SUPERVISOR'].includes(user.role);
 if(path==='/sistema/usuarios')return ['ADMIN','SUPERVISOR'].includes(user.role);
 return true;
}
export function firstRoute(user:User|null):AppRoute{
 return (Object.keys(routes) as AppRoute[]).find(p=>p!=='/operacion/nueva'&&allowedRoute(p,user))??'/inventario';
}
