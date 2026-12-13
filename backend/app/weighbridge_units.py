"""Monthly numbering and descriptive links; no writes to the movement ledger."""
import re
from calendar import monthrange
from datetime import date
from decimal import Decimal
from fastapi import HTTPException
from sqlalchemy import text
from .models import WeighTicket, WeighTicketCancellation, WeighTicketReceipt, InventoryMovement, Product


def folio_key(value):
    return tuple((1,int(p)) if p.isdigit() else (0,p.casefold()) for p in re.split(r'(\d+)',str(value).strip()) if p)


def monthly_numbers(db, rows):
    months={(r.fecha.year,r.fecha.month) for r in rows};numbers={}
    for year,month in months:
        candidates=db.query(WeighTicket).filter(WeighTicket.fecha>=date(year,month,1),
            WeighTicket.fecha<=date(year,month,monthrange(year,month)[1]),
            ~db.query(WeighTicketCancellation).filter(WeighTicketCancellation.ticket_id==WeighTicket.id).exists()).all()
        candidates.sort(key=lambda r:(not bool(r.data.get('folio_bascula')),folio_key(r.data.get('folio_bascula','')),r.fecha,r.data.get('hora_entrada') or '',r.id))
        numbers.update({r.id:i+1 for i,r in enumerate(candidates)})
    return numbers


def lock_months(db,dates):
    for month in sorted({d.strftime('%Y-%m') for d in dates}):
        db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:key))'),{'key':'weigh-month-'+month})


def validate_folio(db,data,ticket_id):
    if not data.folio_bascula:return
    first=data.fecha_entrada.replace(day=1);last=data.fecha_entrada.replace(day=monthrange(first.year,first.month)[1])
    duplicate=db.query(WeighTicket).filter(WeighTicket.id!=ticket_id,WeighTicket.fecha>=first,WeighTicket.fecha<=last,
        ~db.query(WeighTicketCancellation).filter(WeighTicketCancellation.ticket_id==WeighTicket.id).exists()).all()
    if any(folio_key(r.data['folio_bascula'])==folio_key(data.folio_bascula) for r in duplicate):
        raise HTTPException(409,'Ese folio de báscula ya está registrado en el mes. Abre la entrada existente para editarla.')


def validate_receipts(db,data,ticket_id):
    ids=data.recepciones_ids
    if len(ids)!=len(set(ids)):raise HTTPException(422,'Hay recepciones repetidas.')
    for movement_id in ids:
        m=db.get(InventoryMovement,movement_id)
        if not m or m.estado!='VALIDO' or m.tipo_movimiento!='RECEPCION BODEGA':raise HTTPException(422,'Selecciona recepciones válidas de bodega.')
        if data.bodega and m.bodega_destino_id!=data.bodega:raise HTTPException(422,'La recepción pertenece a otra bodega.')
        if data.operacion and m.folio_operacion!=data.operacion:raise HTTPException(422,'La recepción pertenece a otra operación.')
        link=db.get(WeighTicketReceipt,movement_id)
        if link and link.ticket_id!=ticket_id:raise HTTPException(409,'Una recepción ya pertenece a otra unidad de báscula.')


def sync_receipts(db,data,ticket_id,user):
    old=db.query(WeighTicketReceipt).filter(WeighTicketReceipt.ticket_id==ticket_id).all()
    for link in old:
        if link.movement_id not in data.recepciones_ids:db.delete(link)
    existing={r.movement_id for r in old}
    for movement_id in data.recepciones_ids:
        if movement_id not in existing:db.add(WeighTicketReceipt(movement_id=movement_id,ticket_id=ticket_id,created_by=user))


def receipt_summary(db,data):
    rows=[]
    for movement_id in data.recepciones_ids:
        m=db.get(InventoryMovement,movement_id)
        if not m:continue
        p=db.get(Product,m.folio_producto)
        rows.append({'id':m.id,'fecha':str(m.fecha),'producto':m.folio_producto,'nombre':p.name_es if p else m.folio_producto,
            'bodega':m.bodega_destino_id,'operacion':m.folio_operacion,'estado':m.estado,'palets':str(m.palets),'piezas':str(m.piezas),'peso_mt':str(m.peso_mt),
            'largo_m':str(p.largo_m) if p and p.largo_m else None,'ancho_m':str(p.ancho_m) if p and p.ancho_m else None,
            'alto_m':str(p.alto_m) if p and p.alto_m else None})
    valid=[r for r in rows if r['estado']=='VALIDO']
    return {'recepciones':rows,'palets':str(sum((Decimal(r['palets']) for r in valid),Decimal(0))) if rows else None,
        'piezas':str(sum((Decimal(r['piezas']) for r in valid),Decimal(0))) if rows else None,
        'peso_mt':str(sum((Decimal(r['peso_mt']) for r in valid),Decimal(0))) if rows else None}


def unit_summary(capture,descarga,details=False):
    from .weighbridge import allocation, remittance_total
    palets=sum(line.palets for line in capture.lineas)
    known_pieces=[]
    for line in capture.lineas:
        for i in range(line.palets):
            known_pieces.append(line.piezas_detalle[i] if line.piezas_detalle and line.piezas_detalle[i] is not None else line.piezas_por_palet)
    # The scale weighs the whole unit, not just the receipts linked so far.
    # A later product line must count even while its receipt is being linked.
    reference=Decimal(palets) if palets else Decimal(descarga['palets'] or 0)
    return {'numero_unidad':capture.numero_unidad,'folio':capture.folio_bascula,'fecha':str(capture.fecha_entrada),
        'hora':str(capture.hora_entrada or ''),'fechas_descarga':', '.join(sorted({r['fecha'] for r in descarga['recepciones'] if r['estado']=='VALIDO'})),'placas':capture.placas,'bodega':capture.bodega or '',
        'neto_mt':str(capture.peso_neto_kg/1000) if capture.peso_neto_kg is not None else None,'remisiones_mt':str(remittance_total(capture)/1000) if remittance_total(capture) is not None else None,
        'palets_declarados':palets,'piezas_declaradas':sum(known_pieces) if known_pieces and all(p is not None for p in known_pieces) else None,
        'palets_descargados':descarga['palets'],'piezas_descargadas':descarga['piezas'],'descargado_mt':descarga['peso_mt'],
        'promedio_bascula_kg':str((capture.peso_neto_kg/reference).quantize(Decimal('.001'))) if reference>0 and capture.peso_neto_kg is not None else None,
        'recepciones':descarga['recepciones'],'desglose':allocation(capture) if details else None}


def project_units(db,rows):
    from .weighbridge import WeighCapture
    numbers=monthly_numbers(db,rows);rows=sorted(rows,key=lambda r:(r.fecha.year,r.fecha.month,numbers.get(r.id,999999),r.id))
    captures=[WeighCapture.model_validate({**r.data,'numero_unidad':numbers.get(r.id,r.data['numero_unidad'])}) for r in rows]
    if sum(line.palets for c in captures if c.metodo!='PENDIENTE' for line in c.lineas)>50000:
        raise HTTPException(422,'Máximo 50000 palets por archivo. Acota el periodo.')
    return captures,[unit_summary(c,receipt_summary(db,c),True) for c in captures]
