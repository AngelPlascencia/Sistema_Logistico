// Labels for imported data. Keep the original keys for matching and saving records.
const labels:Record<string,string>={
 code:'Código',id:'Identificador',name_es:'Nombre del producto',name_en:'Nombre en inglés',name:'Nombre',product_type:'Tipo de producto',active:'Activo',unidad:'Unidad',type:'Tipo',
 largo_m:'Largo (m)',ancho_m:'Ancho (m)',alto_m:'Alto (m)',volumen_m3:'Volumen (m³)',piezas_por_palet:'Piezas por palet',peso_mt_por_palet:'Peso por palet (MT)',referencia_kg_palet:'Peso teórico por palet (kg)',asignado_kg:'Peso asignado (kg)',piezas_detalle:'Piezas de cada palet',
 buque_viaje:'Buque y viaje',terminal_muelle:'Muelle',fecha_inicio:'Fecha de inicio',fecha_cierre:'Fecha de cierre',responsable:'Responsable',estado:'Estado',fecha:'Fecha',hora:'Hora',
 folio_operacion:'Operación',operacion:'Operación',operation_code:'Operación asignada',folio_producto:'Producto',producto_code:'Producto',producto:'Producto',tipo_movimiento:'Tipo de movimiento',bodega_origen_id:'Almacén de origen',bodega_destino_id:'Almacén o buque de destino',bodega:'Almacén o buque',palets:'Palets',piezas:'Piezas',peso_mt:'Peso (MT)',id_palet_mixto:'Palet mixto',id_palet_mixto_default:'Palet mixto predeterminado',parent_product_code:'Producto del palet mixto',componente_code:'Producto componente',descripcion_componente:'Descripción del componente',
 folio_bascula:'Folio de báscula',numero_unidad:'Número de unidad',fecha_entrada:'Fecha de entrada',hora_entrada:'Hora de entrada',fecha_salida:'Fecha de salida',hora_salida:'Hora de salida',placas:'Placas',conductor:'Conductor',transportista:'Transportista',origen_destino:'Origen y destino',cliente_proveedor:'Cliente o proveedor',peso_bruto_kg:'Peso bruto (kg)',peso_tara_kg:'Tara (kg)',peso_neto_kg:'Peso neto (kg)',peso_remisiones_kg:'Peso de remisiones (kg)',observaciones:'Observaciones y placas de caja',metodo:'Reparto del peso',lineas:'Productos de la unidad',recepciones_ids:'Recepciones vinculadas',fuente:'Forma de captura',
 username:'Usuario',role:'Rol',permissions:'Tareas permitidas',simplified:'Interfaz simplificada',database_epoch:'Identificador de la base de datos',created_at:'Fecha de registro',created_by:'Registrado por',updated_at:'Fecha del último cambio',updated_by:'Modificado por',revision:'Versión guardada',
 fondo:'Color de fondo',tinta:'Color del texto y botones',empresa:'Empresa',lugar:'Lugar',title:'Nombre',kind:'Tipo',file:'Archivo',photo:'Foto',warehouse:'Almacén o buque',operation:'Operación',daytime:'Ajustar horas sin AM/PM',selected:'Datos elegidos',plan:'Plano',geometria:'Medidas del espacio',elementos:'Palets y objetos',margen_m:'Distancia a las paredes (m)',separacion_m:'Separación entre palets (m)',celda_ancho_m:'Ancho de celda (m)',celda_largo_m:'Largo de celda (m)',cantidad:'Cantidad',fila:'Fila',columna:'Columna',movimiento_id:'Movimiento asociado',color:'Color',x_m:'Posición horizontal (m)',y_m:'Posición vertical (m)'
};
export function dataLabel(key:string):string{return labels[key]??(key.replaceAll('_',' ').replace(/^./,letter=>letter.toLocaleUpperCase('es-MX')));}
export function dataPathLabel(path:string[]):string{return path.filter(key=>!['data','value'].includes(key)).map(dataLabel).join(' · ')||'Datos del registro';}
export function displayData(value:unknown,depth=0):string{
 if(value==null||value==='')return 'Sin dato';if(typeof value==='boolean')return value?'Sí':'No';
 if(typeof value!=='object')return String(value);
 if(depth>8)return 'Más datos';
 if('_file'in value)return String((value as {name?:string}).name??'Archivo adjunto');
 if(Array.isArray(value))return value.length?value.map((item,index)=>`${index+1}. ${displayData(item,depth+1)}`).join('\n'):'Sin elementos';
 return Object.entries(value).map(([key,item])=>`${dataLabel(key)}: ${displayData(item,depth+1)}`).join('\n')||'Sin datos';
}
