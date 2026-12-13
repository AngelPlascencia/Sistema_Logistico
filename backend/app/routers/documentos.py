"""One report coordinator; existing stock, allocation and format engines stay unchanged."""
from datetime import date
from io import BytesIO
from typing import Literal
from uuid import UUID
from fastapi import APIRouter,Depends,HTTPException,Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel,Field,ConfigDict
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool
from ..database import get_db
from ..security import get_current_user
from ..models import WeighReportFile,WeighReportFileCancellation,WeighTicket
from ..document_preview import spreadsheet_preview
from ..weighbridge import workbook
from ..weighbridge_pdf import printable_workbook
from . import reportes,bascula
router=APIRouter(prefix='/documentos',tags=['Documentos unificados'])
class ReportParameters(BaseModel):
    model_config=ConfigDict(extra='forbid')
    tipo:Literal['inventario','bascula','movimientos','manifiesto']='inventario'
    contenido:Literal['existencias','entradas']='existencias'
    desde:date
    hasta:date
    fecha:date
    bodega:str|None=None
    operacion:str|None=None
    lugar:str=Field(default='',max_length=180)
    ubicacion:str=Field(default='',max_length=180)
    empresa:str=Field(default='',max_length=180)
    producto:str|None=None
    origen:str|None=None
    destino:str|None=None
    identificador:str|None=None
    estado:Literal['VALIDO','ANULADO']|None=None
    movimiento_tipo:Literal['RECEPCION BODEGA','CARGA A BUQUE']|None=None
    ticket_id:UUID|None=None
class SaveReport(ReportParameters):
    id:UUID

def build_report(db,p,include_pdf=True):
    if p.desde>p.hasta:raise HTTPException(422,'El inicio debe ser anterior al fin del periodo.')
    if p.tipo=='bascula':
        rows=bascula.records(db,p.desde,p.hasta,p.bodega,p.operacion)
        if p.ticket_id:rows=[r for r in rows if r.id==str(p.ticket_id)]
        if not rows:raise HTTPException(422,'No hay unidades en el periodo y filtros seleccionados.')
        captures,summaries=bascula.project_units(db,rows);bascula.require_scale_complete(captures)
        xlsx=workbook(captures,p.fecha,p.lugar,p.ubicacion,p.empresa,summaries).getvalue()
        return xlsx,printable_workbook(xlsx).getvalue() if include_pdf else b'',[{'id':r.id,'revision':r.revision} for r in rows]
    if p.tipo=='inventario':
        xlsx=reportes._inventory_file(db,p.operacion,p.bodega,p.fecha,p.lugar,p.desde,p.hasta,p.contenido).getvalue()
        return xlsx,printable_workbook(xlsx).getvalue() if include_pdf else b'',[]
    if p.tipo=='movimientos':
        rows=reportes._movement_rows(db,p.operacion,p.movimiento_tipo)
        if p.ticket_id:
            ticket=db.get(WeighTicket,str(p.ticket_id))
            if not ticket:raise HTTPException(404,'Entrada no encontrada.')
            linked=set(ticket.data.get('recepciones_ids',[]))
            rows=[row for row in rows if row['id'] in linked]
        rows=[r for r in rows if p.desde<=r['fecha']<=p.hasta and (not p.estado or r['estado']==p.estado)
            and (not p.producto or r['folio_producto']==p.producto) and (not p.origen or r['bodega_origen_id']==p.origen)
            and (not p.destino or r['bodega_destino_id']==p.destino)
            and (not p.bodega or p.bodega in (r['bodega_origen_id'],r['bodega_destino_id']))
            and (not p.identificador or p.identificador.casefold() in r['id'].casefold())]
        headers=['ID','Fecha','Hora','Operación','Tipo','Producto','Origen','Destino','Palets','Piezas','MT','Responsable','Estado','Observaciones']
        keys=['id','fecha','hora','folio_operacion','tipo_movimiento','folio_producto','bodega_origen_id','bodega_destino_id','palets','piezas','peso_mt','responsable','estado','observaciones']
        data=[[r[k] for k in keys] for r in rows]
        pdf_indices=[0,1,3,4,5,6,7,8,9,10,12]
        return reportes._xlsx_response('Movimientos',headers,data,'movimientos.xlsx'),reportes._pdf_response('Movimientos',[headers[i] for i in pdf_indices],[[row[i] for i in pdf_indices] for row in data],'movimientos.pdf') if include_pdf else b'',[]
    if not p.operacion:raise HTTPException(422,'Selecciona una operación para el manifiesto.')
    op=db.execute(text('SELECT code,buque_viaje FROM operations WHERE code=:op'),{'op':p.operacion}).mappings().first()
    if not op:raise HTTPException(422,'Operación inexistente.')
    rows=db.execute(text("""SELECT folio_producto,bodega_destino_id,SUM(palets) palets,SUM(piezas) piezas,SUM(peso_mt) peso_mt
        FROM inventory_movements WHERE estado='VALIDO' AND tipo_movimiento='CARGA A BUQUE' AND folio_operacion=:op
        AND fecha>=:desde AND fecha<=:hasta AND (CAST(:bodega AS TEXT) IS NULL OR bodega_destino_id=:bodega)
        GROUP BY folio_producto,bodega_destino_id ORDER BY folio_producto,bodega_destino_id"""),{'op':p.operacion,'desde':p.desde,'hasta':p.hasta,'bodega':p.bodega}).mappings().all()
    headers=['Producto','Bodega buque','Palets','Piezas','Peso MT'];data=[[r[k] for k in ['folio_producto','bodega_destino_id','palets','piezas','peso_mt']] for r in rows]
    totals=['','TOTALES',*[sum(r[k] or 0 for r in rows) for k in ['palets','piezas','peso_mt']]]
    title=f"Manifiesto de carga - {p.operacion} - {op['buque_viaje'] or ''}"
    return reportes._xlsx_response(title,headers,data,'manifiesto.xlsx',totals),reportes._pdf_response(title,headers,data,'manifiesto.pdf',totals) if include_pdf else b'',[]
async def report_bytes(db,p,include_pdf=True):
    xlsx,pdf,sources=await run_in_threadpool(build_report,db,p,include_pdf)
    async def collect(value):
        if isinstance(value,bytes):return value
        chunks=[]
        async for chunk in value.body_iterator:chunks.append(chunk.encode() if isinstance(chunk,str) else chunk)
        return b''.join(chunks)
    return await collect(xlsx),await collect(pdf),sources
@router.get('/vista')
async def preview(p:ReportParameters=Depends(),hoja:int=Query(0,ge=0),offset:int=Query(0,ge=0),db:Session=Depends(get_db),user=Depends(get_current_user)):
    xlsx,_,_=await report_bytes(db,p,False);return spreadsheet_preview(xlsx,hoja,offset)
@router.get('/export/{extension}')
async def download(extension:Literal['xlsx','pdf'],p:ReportParameters=Depends(),db:Session=Depends(get_db),user=Depends(get_current_user)):
    xlsx,pdf,_=await report_bytes(db,p,extension=='pdf')
    return StreamingResponse(BytesIO(pdf if extension=='pdf' else xlsx),media_type='application/pdf' if extension=='pdf' else 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',headers={'Content-Disposition':f'inline; filename="{p.tipo}_{p.fecha}.{extension}"'})
@router.post('/archivos')
async def save(body:SaveReport,db:Session=Depends(get_db),user=Depends(get_current_user)):
    params=body.model_dump(mode='json',exclude={'id'});existing=db.get(WeighReportFile,str(body.id))
    if existing:
        if db.get(WeighReportFileCancellation,existing.id):raise HTTPException(409,'El archivo fue eliminado. Genera otra versión.')
        if existing.created_by!=user.username or existing.parameters!=params:raise HTTPException(409,'El identificador corresponde a otra versión.')
        return bascula.file_metadata(existing)
    xlsx,pdf,sources=await report_bytes(db,body)
    row=WeighReportFile(id=str(body.id),fecha=body.fecha,desde=body.desde,hasta=body.hasta,parameters=params,sources=sources,xlsx=xlsx,pdf=pdf,created_by=user.username)
    try:db.add(row);db.commit()
    except IntegrityError:db.rollback();raise HTTPException(409,'La versión ya existe; consulta el historial antes de repetir.')
    return bascula.file_metadata(row)
