from datetime import date
from decimal import Decimal
from io import BytesIO
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator, ConfigDict
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from ..database import get_db
from ..access import assigned_operation, require_scope, require_ticket_scope, require_capture_scope
from ..models import WeighTicket, WeighTicketRevision, WeighCaptureDefaults, WeighTicketCancellation, WeighReportFile, WeighReportFileCancellation, WeighTicketReceipt, InventoryMovement, Product, Warehouse, Operation
from ..security import get_current_user, require_roles
from ..document_preview import spreadsheet_preview
from ..weighbridge_pdf import printable_workbook
from ..weighbridge_units import monthly_numbers, lock_months, validate_folio, validate_receipts, sync_receipts, receipt_summary, unit_summary, project_units
from ..weighbridge import WeighCapture, allocation, workbook, missing_scale_fields
from ..unit_reception import confirm_merchandise, guard_merchandise_edit, confirmation
from .. import schemas,crud

router = APIRouter(prefix='/bascula', tags=['Báscula'])
writer = require_roles('ADMIN','SUPERVISOR','OPERADOR')


class SaveTicket(BaseModel):
    id: UUID
    revision: int = Field(default=0, ge=0)
    data: WeighCapture


def serialize(ticket, cancellation=None,db=None):
    payload=dict(ticket.data)
    if db:payload['numero_unidad']=monthly_numbers(db,[ticket]).get(ticket.id,payload['numero_unidad'])
    data = WeighCapture.model_validate(payload)
    return {'id':ticket.id, 'revision':ticket.revision, 'data':data.model_dump(mode='json'),
            'descarga':receipt_summary(db,data) if db else None,
            'resumen':unit_summary(data,receipt_summary(db,data)) if db else None,
            'bascula_pendiente':missing_scale_fields(data),'recepcion_confirmada':bool(confirmation(db,ticket.id)) if db else False,
            'created_by':ticket.created_by, 'updated_by':ticket.updated_by,
            'desglose':allocation(data), 'estado':'ELIMINADA' if cancellation else 'ACTIVA',
            'eliminacion':{'motivo':cancellation.motivo,'usuario':cancellation.changed_by,'fecha':cancellation.changed_at} if cancellation else None}


def validate_links(data, db, fill_defaults=True):
    if data.fuente == 'FOTO' and not data.ocr_revisado:
        raise HTTPException(422,'Revisa los campos leídos de la foto y confirma la revisión antes de guardar.')
    for model, code, label in ((Warehouse,data.bodega,'Bodega'),(Operation,data.operacion,'Operación')):
        if code and db.get(model,code) is None:
            raise HTTPException(422,f'{label} inexistente.')
    for line in data.lineas:
        if line.producto_code and db.get(Product,line.producto_code) is None:
            raise HTTPException(422,'Producto inexistente. Selecciona un producto del catálogo o usa una descripción sin código.')
        p=db.get(Product,line.producto_code) if line.producto_code else None
        if p and fill_defaults:
            for attr in ('largo_m','ancho_m','alto_m'):
                if getattr(line,attr) is None and getattr(p,attr):setattr(line,attr,getattr(p,attr))
            if line.piezas_por_palet is None and p.piezas_por_palet is not None and p.piezas_por_palet==int(p.piezas_por_palet):line.piezas_por_palet=int(p.piezas_por_palet)


def records(db, desde, hasta, bodega, operacion, include_deleted=False,user=None):
    if desde > hasta:
        raise HTTPException(422,'El inicio debe ser anterior al fin del periodo.')
    q=db.query(WeighTicket).filter(WeighTicket.fecha>=desde,WeighTicket.fecha<=hasta)
    if not include_deleted:q=q.filter(~db.query(WeighTicketCancellation).filter(WeighTicketCancellation.ticket_id==WeighTicket.id).exists())
    if user and assigned_operation(db,user):q=q.filter(WeighTicket.data['operacion'].as_string()==assigned_operation(db,user).code,WeighTicket.created_by==user.username)
    if bodega:q=q.filter(WeighTicket.data['bodega'].as_string()==bodega)
    if operacion:q=q.filter(WeighTicket.data['operacion'].as_string()==operacion)
    rows=q.order_by(WeighTicket.fecha,WeighTicket.created_at,WeighTicket.id).limit(501).all()
    if len(rows)>500:raise HTTPException(422,'Acota el periodo o ubicación: máximo 500 unidades por consulta.')
    return rows


@router.post('/calcular')
def calculate(data: WeighCapture, user=Depends(get_current_user)):
    return allocation(data)

class ReceptionProduct(BaseModel):
    model_config=ConfigDict(extra='forbid',str_strip_whitespace=True)
    operation:str|None=Field(default=None,max_length=180)
    name_es:str=Field(min_length=1,max_length=180)
    referencia_kg_palet:Decimal|None=Field(default=None,gt=0,le=10000000,allow_inf_nan=False,max_digits=11,decimal_places=3)
    piezas_por_palet:int|None=Field(default=None,ge=0,le=10000000)
    largo_m:Decimal|None=Field(default=None,gt=0,le=1000,allow_inf_nan=False)
    ancho_m:Decimal|None=Field(default=None,gt=0,le=1000,allow_inf_nan=False)
    alto_m:Decimal|None=Field(default=None,gt=0,le=1000,allow_inf_nan=False)

@router.post('/productos',status_code=201)
def create_reception_product(body:ReceptionProduct,db:Session=Depends(get_db),user=Depends(writer)):
    from sqlalchemy import text
    from ..excel_resolution import next_code
    require_scope(db,user,body.operation,'recepcion')
    try:
        if body.operation:crud.validar_operacion_activa(db,body.operation)
        db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:key))'),{'key':'reception-product-code'})
        code=next_code('PRD-001',{r[0] for r in db.query(Product.code).all()})
        values=body.model_dump(exclude={'operation','referencia_kg_palet'})
        return crud.agregar_producto(db,schemas.ProductCreate(code=code,**values,
            peso_mt_por_palet=body.referencia_kg_palet/1000 if body.referencia_kg_palet is not None else None))
    except ValueError as exc:
        db.rollback();raise HTTPException(422,str(exc))
    except IntegrityError:
        db.rollback();raise HTTPException(409,'El catálogo cambió. Revisa los productos e intenta de nuevo.')


@router.get('')
def list_tickets(desde:date, hasta:date, bodega:str|None=None, operacion:str|None=None, incluir_eliminadas:bool=False,
                 db:Session=Depends(get_db), user=Depends(get_current_user)):
    rows=records(db,desde,hasta,bodega,operacion,incluir_eliminadas,user)
    deleted={r.ticket_id for r in db.query(WeighTicketCancellation).filter(WeighTicketCancellation.ticket_id.in_([x.id for x in rows])).all()}
    numbers=monthly_numbers(db,rows);rows.sort(key=lambda r:(r.fecha.year,r.fecha.month,numbers.get(r.id,999999),r.id))
    # List responses omit OCR text and per-pallet detail.
    return [{'id':r.id,'revision':r.revision,'created_by':r.created_by,
             'estado':'ELIMINADA' if r.id in deleted else 'ACTIVA','bascula_pendiente':missing_scale_fields(WeighCapture.model_validate(r.data)),
             'descarga':receipt_summary(db,WeighCapture.model_validate(r.data)),
             'resumen':unit_summary(WeighCapture.model_validate({**r.data,'numero_unidad':numbers.get(r.id,r.data['numero_unidad'])}),receipt_summary(db,WeighCapture.model_validate(r.data))),
             'data':{**{k:v for k,v in r.data.items() if k!='texto_ocr'},'numero_unidad':numbers.get(r.id,r.data['numero_unidad'])}} for r in rows]


@router.get('/export.xlsx')
def export(desde:date, hasta:date, fecha:date, lugar:str=Query('',max_length=180),
           ubicacion:str=Query('',max_length=180), empresa:str=Query('',max_length=180),
           bodega:str|None=None, operacion:str|None=None, id:UUID|None=None,
           db:Session=Depends(get_db), user=Depends(get_current_user)):
    if id:
        row=db.get(WeighTicket,str(id))
        if not row:raise HTTPException(404,'Unidad no encontrada.')
        if db.get(WeighTicketCancellation,row.id):raise HTTPException(409,'La entrada está eliminada. Usa los archivos guardados para consultar versiones previas.')
        rows=[row]
    else:rows=records(db,desde,hasta,bodega,operacion)
    captures,summaries=project_units(db,rows)
    require_scale_complete(captures)
    output=workbook(captures,fecha,lugar,ubicacion,empresa,summaries)
    return StreamingResponse(output,media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        headers={'Content-Disposition':f'attachment; filename="INVENTARIO_BASCULA_{fecha:%d%m%Y}.xlsx"'})


def require_scale_complete(captures):
    pending=[(c,missing_scale_fields(c)) for c in captures if missing_scale_fields(c)]
    if pending:
        details='; '.join(f"Unidad {c.numero_unidad} ({c.folio_bascula or c.placas or 'sin folio'}): {', '.join(fields)}" for c,fields in pending[:10])
        raise HTTPException(422,f'No se puede generar el inventario de báscula: {len(pending)} unidades tienen datos pendientes. {details}')


FIXED_FIELDS = {'origen_destino','transportista','cliente_proveedor','producto',
                'lugar','ubicacion','empresa','operacion','bodega'}


class CaptureDefaults(BaseModel):
    valores: dict[str, str] = Field(default_factory=dict, max_length=9)

    @field_validator('valores')
    @classmethod
    def validate_values(cls, values):
        if set(values) - FIXED_FIELDS or any(len(v)>180 for v in values.values()):
            raise ValueError('Selecciona solo datos de contexto; nombre, placas, folio y pesos siempre se capturan por unidad.')
        return {k:v.strip() for k,v in values.items()}


@router.get('/preferencias/captura')
def get_defaults(db:Session=Depends(get_db),user=Depends(get_current_user)):
    row=db.get(WeighCaptureDefaults,user.username)
    return {'valores':row.data if row else {}}


@router.put('/preferencias/captura')
def save_defaults(body:CaptureDefaults,db:Session=Depends(get_db),user=Depends(writer)):
    values=body.valores
    for model, key in ((Warehouse,'bodega'),(Operation,'operacion')):
        if values.get(key) and db.get(model,values[key]) is None:
            raise HTTPException(422,'Revisa la ubicación u operación de los datos fijos.')
    row=db.get(WeighCaptureDefaults,user.username)
    if row:row.data=values
    else:db.add(WeighCaptureDefaults(username=user.username,data=values))
    db.commit()
    return {'valores':values}


class ReportRequest(BaseModel):
    model_config=ConfigDict(extra='forbid')
    id:UUID
    desde:date
    hasta:date
    fecha:date
    lugar:str=Field(default='',max_length=180)
    ubicacion:str=Field(default='',max_length=180)
    empresa:str=Field(default='',max_length=180)
    bodega:str|None=None
    operacion:str|None=None
    ticket_id:UUID|None=None


def file_metadata(row):
    return {'id':row.id,'fecha':row.fecha,'desde':row.desde,'hasta':row.hasta,
        'unidades':len(row.sources),'created_by':row.created_by,'created_at':row.created_at,
        'ubicacion':row.parameters.get('ubicacion',''),'tipo':row.parameters.get('tipo','bascula'),'ticket_id':row.parameters.get('ticket_id')}


@router.post('/archivos')
def generate_report(body:ReportRequest,db:Session=Depends(get_db),user=Depends(get_current_user)):
    parameters=body.model_dump(mode='json',exclude={'id'})
    existing=db.get(WeighReportFile,str(body.id))
    if existing:
        if db.get(WeighReportFileCancellation,existing.id):raise HTTPException(409,'Este archivo fue eliminado. Genera uno nuevo.')
        if existing.created_by!=user.username or existing.parameters!=parameters:raise HTTPException(409,'Este archivo ya existe con otros parámetros.')
        return file_metadata(existing)
    if body.desde>body.hasta:raise HTTPException(422,'Revisa las fechas del periodo.')
    if body.ticket_id:
        row=db.query(WeighTicket).filter(WeighTicket.id==str(body.ticket_id)).with_for_update().first()
        if not row:raise HTTPException(404,'Entrada no encontrada.')
        if db.get(WeighTicketCancellation,row.id):raise HTTPException(409,'La entrada está eliminada; consulta un archivo guardado.')
        rows=[row]
    else:
        rows=records(db,body.desde,body.hasta,body.bodega,body.operacion)
    if not rows:raise HTTPException(422,'No hay entradas activas para generar el archivo de este periodo.')
    captures,summaries=project_units(db,rows)
    require_scale_complete(captures)
    xlsx=workbook(captures,body.fecha,body.lugar,body.ubicacion,body.empresa,summaries).getvalue()
    pdf=printable_workbook(xlsx).getvalue()
    row=WeighReportFile(id=str(body.id),fecha=body.fecha,desde=body.desde,hasta=body.hasta,
        parameters=parameters,sources=[{'id':r.id,'revision':r.revision} for r in rows],
        xlsx=xlsx,pdf=pdf,created_by=user.username)
    try:db.add(row);db.commit()
    except IntegrityError:
        db.rollback();raise HTTPException(409,'El archivo ya fue generado. Consulta el historial.')
    return file_metadata(row)


@router.get('/archivos')
def list_files(fecha:date|None=None,offset:int=Query(0,ge=0),db:Session=Depends(get_db),user=Depends(get_current_user)):
    q=db.query(WeighReportFile.id,WeighReportFile.fecha,WeighReportFile.desde,WeighReportFile.hasta,
        WeighReportFile.sources,WeighReportFile.parameters,WeighReportFile.created_by,WeighReportFile.created_at)
    q=q.filter(~WeighReportFile.id.in_(db.query(WeighReportFileCancellation.file_id)))
    if fecha:q=q.filter(WeighReportFile.fecha==fecha)
    return {'total':q.count(),'items':[file_metadata(r) for r in q.order_by(WeighReportFile.created_at.desc(),WeighReportFile.id.desc()).offset(offset).limit(25).all()]}


@router.delete('/archivos/{file_id}')
def delete_report(file_id:UUID,db:Session=Depends(get_db),user=Depends(require_roles('ADMIN','SUPERVISOR'))):
    row=db.query(WeighReportFile).filter(WeighReportFile.id==str(file_id)).with_for_update().first()
    if not row:raise HTTPException(404,'Archivo no encontrado.')
    if not db.get(WeighReportFileCancellation,row.id):
        db.add(WeighReportFileCancellation(file_id=row.id,changed_by=user.username))
        db.commit()
    return {'id':row.id,'estado':'ELIMINADO'}


@router.get('/archivos/{file_id}/vista')
def preview_report(file_id:UUID,hoja:int=Query(0,ge=0),offset:int=Query(0,ge=0),db:Session=Depends(get_db),user=Depends(get_current_user)):
    row=db.get(WeighReportFile,str(file_id))
    if not row or db.get(WeighReportFileCancellation,str(file_id)):raise HTTPException(404,'Archivo no encontrado.')
    try:return spreadsheet_preview(row.xlsx,hoja,offset)
    except ValueError as exc:raise HTTPException(422,str(exc))


@router.get('/archivos/{file_id}/{extension}')
def download_report(file_id:UUID,extension:str,db:Session=Depends(get_db),user=Depends(get_current_user)):
    if extension not in ('xlsx','pdf'):raise HTTPException(404,'Formato inexistente.')
    row=db.get(WeighReportFile,str(file_id))
    if not row or db.get(WeighReportFileCancellation,str(file_id)):raise HTTPException(404,'Archivo no encontrado.')
    filename=f'INVENTARIO_BASCULA_{row.fecha:%d%m%Y}_{row.id[:8]}.{extension}'
    media='application/pdf' if extension=='pdf' else 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    return StreamingResponse(BytesIO(getattr(row,extension)),media_type=media,
        headers={'Content-Disposition':f'attachment; filename="{filename}"'})


@router.get('/recepciones')
def available_receipts(bodega:str|None=None,operacion:str|None=None,ticket_id:UUID|None=None,db:Session=Depends(get_db),user=Depends(get_current_user)):
    assigned=assigned_operation(db,user)
    if assigned:operacion=assigned.code
    if ticket_id:
        ticket=db.get(WeighTicket,str(ticket_id))
        if not ticket:raise HTTPException(404,'Unidad no encontrada.')
        require_ticket_scope(db,user,ticket)
    q=db.query(InventoryMovement).filter(InventoryMovement.estado=='VALIDO',InventoryMovement.tipo_movimiento=='RECEPCION BODEGA')
    if bodega:q=q.filter(InventoryMovement.bodega_destino_id==bodega)
    if operacion:q=q.filter(InventoryMovement.folio_operacion==operacion)
    candidates=q.order_by(InventoryMovement.fecha.desc(),InventoryMovement.id).limit(1000).all()
    # Keep older or voided links visible so an operator can remove them explicitly.
    if ticket_id:
        selected=db.query(InventoryMovement).join(WeighTicketReceipt,WeighTicketReceipt.movement_id==InventoryMovement.id).filter(WeighTicketReceipt.ticket_id==str(ticket_id)).all()
        known={m.id for m in candidates};candidates.extend(m for m in selected if m.id not in known)
    ids=[m.id for m in candidates]
    links={r.movement_id:r.ticket_id for r in db.query(WeighTicketReceipt).filter(WeighTicketReceipt.movement_id.in_(ids)).all()}
    return [{'id':m.id,'fecha':m.fecha,'operacion':m.folio_operacion,'producto':m.folio_producto,'bodega':m.bodega_destino_id,
        'estado':m.estado,'palets':m.palets,'piezas':m.piezas,'peso_mt':m.peso_mt,'ticket_id':links.get(m.id)} for m in candidates]


@router.get('/{id}')
def get_ticket(id:UUID,db:Session=Depends(get_db),user=Depends(get_current_user)):
    row=db.get(WeighTicket,str(id))
    if not row:raise HTTPException(404,'Unidad no encontrada.')
    require_ticket_scope(db,user,row)
    return serialize(row,db.get(WeighTicketCancellation,row.id),db)


@router.post('')
def create(body:SaveTicket,db:Session=Depends(get_db),user=Depends(writer)):
    require_capture_scope(db,user,body.data.operacion)
    validate_links(body.data,db)
    key=str(body.id);data=body.data.model_dump(mode='json');data['numero_unidad']=1
    lock_months(db,[body.data.fecha_entrada])
    existing=db.get(WeighTicket,key)
    if existing:
        if db.get(WeighTicketCancellation,key):raise HTTPException(409,'Esta entrada está eliminada.')
        if existing.created_by==user.username and {**WeighCapture.model_validate(existing.data).model_dump(mode='json'),'numero_unidad':1}==data:return serialize(existing,db=db)
        raise HTTPException(409,'Esta unidad ya fue guardada. Actualiza el listado antes de continuar.')
    validate_folio(db,body.data,key);validate_receipts(db,body.data,key)
    if body.revision!=0:raise HTTPException(409,'Una unidad nueva debe tener revisión cero.')
    row=WeighTicket(id=key,fecha=body.data.fecha_entrada,data=data,revision=1,
                    created_by=user.username,updated_by=user.username)
    try:
        db.add(row);db.flush();sync_receipts(db,body.data,key,user.username)
        db.add(WeighTicketRevision(ticket_id=key,revision=1,data=data,changed_by=user.username))
        db.commit()
    except IntegrityError:
        db.rollback();raise HTTPException(409,'La unidad ya existe; actualiza el listado.')
    return serialize(row,db=db)


@router.put('/{id}')
def update(id:UUID,body:SaveTicket,db:Session=Depends(get_db),user=Depends(writer)):
    if str(id)!=str(body.id):raise HTTPException(422,'El ID del documento no coincide.')
    require_capture_scope(db,user,body.data.operacion)
    validate_links(body.data,db,fill_defaults=confirmation(db,str(id)) is None)
    row=db.query(WeighTicket).filter(WeighTicket.id==str(id)).with_for_update().first()
    if not row:raise HTTPException(404,'Unidad no encontrada.')
    require_ticket_scope(db,user,row)
    if db.get(WeighTicketCancellation,row.id):raise HTTPException(409,'Esta entrada está eliminada y no se puede editar.')
    if user.role=='OPERADOR' and row.created_by!=user.username:
        raise HTTPException(403,'Solo puedes editar tus capturas de báscula.')
    if row.revision!=body.revision:
        raise HTTPException(409,'Otra sesión modificó esta unidad. Vuelve a cargarla antes de guardar.')
    lock_months(db,[row.fecha,body.data.fecha_entrada]);validate_folio(db,body.data,row.id)
    if 'recepciones_ids' not in body.data.model_fields_set:body.data.recepciones_ids=row.data.get('recepciones_ids',[])
    guard_merchandise_edit(db,row,body.data)
    validate_receipts(db,body.data,row.id);sync_receipts(db,body.data,row.id,user.username)
    row.data=body.data.model_dump(mode='json');row.data['numero_unidad']=1;row.fecha=body.data.fecha_entrada
    row.revision+=1;row.updated_by=user.username
    db.add(WeighTicketRevision(ticket_id=row.id,revision=row.revision,data=row.data,changed_by=user.username))
    try:db.commit()
    except IntegrityError:
        db.rollback();raise HTTPException(409,'Una recepción fue vinculada por otra sesión. Actualiza la unidad.')
    return serialize(row,db=db)


class ConfirmReceipt(BaseModel):
    revision:int=Field(ge=1)


@router.post('/{id}/recepcion')
def confirm_unit(id:UUID,body:ConfirmReceipt,db:Session=Depends(get_db),user=Depends(writer)):
    row=db.query(WeighTicket).filter(WeighTicket.id==str(id)).with_for_update().first()
    if not row:raise HTTPException(404,'Unidad no encontrada.')
    require_ticket_scope(db,user,row)
    if db.get(WeighTicketCancellation,row.id):raise HTTPException(409,'La unidad está eliminada.')
    confirm_merchandise(db,user,row,body.revision)
    return serialize(row,db=db)


class RemoveTicket(BaseModel):
    model_config=ConfigDict(extra='forbid',str_strip_whitespace=True)
    revision:int=Field(ge=1)
    motivo:str=Field(min_length=3,max_length=500)


@router.delete('/{id}')
def remove(id:UUID,body:RemoveTicket,db:Session=Depends(get_db),user=Depends(writer)):
    row=db.query(WeighTicket).filter(WeighTicket.id==str(id)).with_for_update().first()
    if not row:raise HTTPException(404,'Entrada no encontrada.')
    if user.role=='OPERADOR' and row.created_by!=user.username:raise HTTPException(403,'Solo puedes eliminar tus capturas de báscula.')
    if db.get(WeighTicketCancellation,row.id):raise HTTPException(409,'La entrada ya está eliminada.')
    if row.revision!=body.revision:raise HTTPException(409,'La entrada cambió. Actualiza el listado antes de eliminarla.')
    row.data={**row.data,'numero_unidad':monthly_numbers(db,[row]).get(row.id,row.data['numero_unidad'])}
    row.revision+=1;row.updated_by=user.username
    cancellation=WeighTicketCancellation(ticket_id=row.id,revision=row.revision,motivo=body.motivo,changed_by=user.username)
    db.add(cancellation)
    db.query(WeighTicketReceipt).filter(WeighTicketReceipt.ticket_id==row.id).delete(synchronize_session=False)
    db.add(WeighTicketRevision(ticket_id=row.id,revision=row.revision,data=row.data,changed_by=user.username))
    db.commit();return serialize(row,cancellation,db)
