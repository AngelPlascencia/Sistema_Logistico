/** Original line drawings for the permanent application navigation. */
const drawings={
 dashboard:['M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
 operacion:['M3 4h11v10H3zM14 8h4l3 4v5h-3M3 14v3h2m4 0h5','M9 7v4m-2-2 2 2 2-2','M9 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0M19 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0'],
 inventario:['M3 3h11v18H3zM7 7h3M7 11h3M7 15h3','M14 11l4-2 4 2v8l-4 2-4-2zM14 11l4 2 4-2M18 13v8'],
 plano:['M3 3h18v18H3zM3 8h18M8 3v18','M11 11h4v4h-4zM17 11h2v7h-8v-1'],
 sistema:['M4 5h16M4 12h16M4 19h16','M7 3h4v4H7zM14 10h4v4h-4zM7 17h4v4H7z'],
 offline:['M7 15H6a4 4 0 0 1-.4-8 6 6 0 0 1 11.5-1A4.5 4.5 0 0 1 19 15h-2','M12 10v11m-3-3 3 3 3-3'],
} as const;
export type NavigationIcon=keyof typeof drawings;
export function navigationIcon(name:NavigationIcon){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 for(const [key,value]of Object.entries({class:'icon navigation-icon',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.65','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,value);
 for(const d of drawings[name]){const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',d);svg.append(path);}
 return svg;
}
