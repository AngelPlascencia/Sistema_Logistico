"""Link a confirmed receipt to a scale ticket in the same transaction."""
from decimal import Decimal
from fastapi import HTTPException
from . import models
from .access import assigned_operation
from .weighbridge import WeighCapture, allocation, theoretical_weights


def prepare_receipt_link(db,user,data):
    if not data.weigh_ticket_id:return None
    ticket=db.query(models.WeighTicket).filter(models.WeighTicket.id==data.weigh_ticket_id).with_for_update().first()
    if not ticket or db.get(models.WeighTicketCancellation,data.weigh_ticket_id):raise HTTPException(422,'Selecciona un ticket activo.')
    if ticket.data.get('operacion')!=data.folio_operacion:raise HTTPException(422,'El ticket pertenece a otra operación.')
    if ticket.data.get('bodega') and ticket.data['bodega']!=data.bodega_destino_id:raise HTTPException(422,'El ticket pertenece a otra bodega.')
    return ticket


def finish_receipt_link(db,user,ticket,movement):
    ticket.data={**ticket.data,'recepciones_ids':[*ticket.data.get('recepciones_ids',[]),movement.id]}
    ticket.revision+=1;ticket.updated_by=user.username
    db.add(models.WeighTicketReceipt(movement_id=movement.id,ticket_id=ticket.id,created_by=user.username))
    db.add(models.WeighTicketRevision(ticket_id=ticket.id,revision=ticket.revision,data=ticket.data,changed_by=user.username))
    db.commit();db.refresh(movement)


def available_units(db,user,operation_code=None):
    from .access import profile
    access=profile(db,user);operation=assigned_operation(db,user)
    if access and not set(access.permissions)&{'recepcion','bascula'}:raise HTTPException(403,'No tienes habilitada recepción o báscula.')
    if operation:operation_code=operation.code
    q=db.query(models.WeighTicket).filter(~db.query(models.WeighTicketCancellation).filter(models.WeighTicketCancellation.ticket_id==models.WeighTicket.id).exists())
    if operation_code:q=q.filter(models.WeighTicket.data['operacion'].as_string()==operation_code)
    result=[]
    for ticket in q.order_by(models.WeighTicket.fecha.desc(),models.WeighTicket.created_at.desc()).limit(200).all():
        capture=WeighCapture.model_validate(ticket.data);products={}
        for line in capture.lineas:
            if not line.producto_code:continue
            item=products.setdefault(line.producto_code,{'producto':line.producto_code,'palets':0,'piezas':0,'peso_mt':Decimal(0)})
            item['palets']+=line.palets
            pieces=[line.piezas_detalle[i] if line.piezas_detalle and line.piezas_detalle[i] is not None else line.piezas_por_palet for i in range(line.palets)]
            item['piezas']=None if item['piezas'] is None or any(v is None for v in pieces) else item['piezas']+sum(pieces)
        for line in capture.lineas:
            if line.producto_code in products:
                values=theoretical_weights(line)
                item=products[line.producto_code]
                if any(v is None for v in values):item['peso_mt']=None
                elif item['peso_mt'] is not None:item['peso_mt']+=sum(values)/1000
        linked=db.query(models.InventoryMovement).join(models.WeighTicketReceipt,models.InventoryMovement.id==models.WeighTicketReceipt.movement_id).filter(models.WeighTicketReceipt.ticket_id==ticket.id,models.InventoryMovement.estado=='VALIDO').all()
        for movement in linked:
            item=products.get(movement.folio_producto)
            if item:
                for field in ['palets','piezas','peso_mt']:
                    if item[field] is not None:item[field]=max(0,Decimal(item[field])-getattr(movement,field))
        result.append({'id':ticket.id,'folio':capture.folio_bascula,'placas':capture.placas,'fecha':capture.fecha_entrada,'bodega':capture.bodega,'productos':list(products.values())})
    return result
