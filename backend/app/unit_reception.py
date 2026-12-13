"""Confirm a unit's merchandise from remittance weights, independently of scale completion."""
from decimal import Decimal
from fastapi import HTTPException
from . import models, schemas, crud
from .access import require_scope
from .weighbridge import WeighCapture, LoadLine, theoretical_weights


def confirmation(db,ticket_id):
    return db.get(models.UnitReceiptConfirmation,ticket_id)


def confirmed_bindings(db,row,lock=False):
    """Match only this confirmation's own movements, including older saved versions."""
    lines=[LoadLine.model_validate(line) for line in row.data['lineas']]
    query=db.query(models.InventoryMovement).filter(models.InventoryMovement.id.in_(row.data['movimientos']))
    if lock:query=query.populate_existing().with_for_update()
    available=query.all();bindings=[]
    for line in lines:
        pieces=sum((line.piezas_detalle[i] if line.piezas_detalle and line.piezas_detalle[i] is not None else line.piezas_por_palet) or 0 for i in range(line.palets))
        weight=sum(theoretical_weights(line),Decimal(0))/1000
        match=next((m for m in available if m.folio_producto==line.producto_code and (m.id_palet_mixto or '')==(line.id_palet_mixto or '')
            and m.palets==line.palets and m.piezas==pieces and m.peso_mt==weight),None)
        if match is None:raise HTTPException(409,'No se puede conciliar la confirmación anterior. Revisa sus movimientos con ADMIN.')
        available.remove(match);bindings.append((line,match))
    return bindings


def retained_lines(data,bindings):
    retained={}
    for line,movement in bindings:
        if movement.estado!='VALIDO':continue
        index=next((i for i,candidate in enumerate(data.lineas) if i not in retained and candidate==line),None)
        if index is None:raise HTTPException(409,'Conserva los productos ya recibidos, sus cantidades, pesos y medidas. Puedes agregar productos faltantes. Para corregir una línea recibida, elimina primero su movimiento con contraseña.')
        retained[index]=movement.id
    return retained


def guard_merchandise_edit(db,ticket,data):
    row=confirmation(db,ticket.id)
    if not row:return
    bindings=confirmed_bindings(db,row)
    retained=retained_lines(data,bindings)
    if retained:
        before=WeighCapture.model_validate(ticket.data)
        if (data.operacion,data.bodega,data.fecha_entrada)!=(before.operacion,before.bodega,before.fecha_entrada):
            raise HTTPException(409,'Conserva la operación, fecha y destino de la mercancía recibida.')
        if not set(retained.values()).issubset(data.recepciones_ids):raise HTTPException(409,'No desvincules una recepción confirmada sin eliminarla primero.')
    voided={m.id for _,m in bindings if m.estado!='VALIDO'}
    data.recepciones_ids=[key for key in data.recepciones_ids if key not in voided]


def confirm_merchandise(db,user,ticket,revision):
    data=WeighCapture.model_validate(ticket.data)
    require_scope(db,user,data.operacion,'recepcion')
    old=confirmation(db,ticket.id)
    retained={}
    if old:
        retained=retained_lines(data,confirmed_bindings(db,old,lock=True))
        if retained and len(retained)==len(data.lineas):return  # Idempotent retry: no duplicate ledger writes.
        if set(data.recepciones_ids)-set(old.data['movimientos']):raise HTTPException(409,'La unidad tiene otras recepciones vinculadas. Revisa esos movimientos antes de confirmar para evitar duplicarlos.')
    elif data.recepciones_ids:
        raise HTTPException(409,'La unidad ya tiene recepciones vinculadas. Revisa esos movimientos para evitar una descarga duplicada.')
    if ticket.revision!=revision:raise HTTPException(409,'La unidad cambió. Ábrela de nuevo antes de confirmar la recepción.')
    if not data.operacion or not data.bodega or not data.lineas:raise HTTPException(422,'Para recibir mercancía completa operación, almacén y productos/palets de la unidad.')
    dimensions={}
    for line in data.lineas:
        if not line.producto_code or any(x is None for x in theoretical_weights(line)) or any(getattr(line,k) is None for k in ['largo_m','ancho_m','alto_m']):
            raise HTTPException(422,'Para el inventario general completa producto de catálogo, palets, peso teórico de remisión y largo/ancho/alto de cada producto. Los datos de báscula pueden quedar pendientes.')
        dims=(line.largo_m,line.ancho_m,line.alto_m)
        if line.producto_code in dimensions and dimensions[line.producto_code]!=dims:raise HTTPException(422,'Las medidas habituales de un mismo producto deben coincidir en las líneas de la unidad.')
        dimensions[line.producto_code]=dims
    # Product dimensions remain common, as in the stable catalogue; all changes are atomic.
    for code in sorted({line.producto_code for i,line in enumerate(data.lineas) if i not in retained}):
        product=db.query(models.Product).filter(models.Product.code==code).with_for_update().first()
        if not product or not product.active:raise HTTPException(422,'Selecciona productos activos.')
        product.largo_m,product.ancho_m,product.alto_m=dimensions[code]
    new_ids=[]
    for index,line in sorted(enumerate(data.lineas),key=lambda entry:(entry[1].producto_code,entry[1].id_palet_mixto or '')):
        if index in retained:continue
        pieces=[line.piezas_detalle[i] if line.piezas_detalle and line.piezas_detalle[i] is not None else line.piezas_por_palet for i in range(line.palets)]
        body=schemas.RecepcionRequest(folio_operacion=data.operacion,folio_producto=line.producto_code,bodega_destino_id=data.bodega,
            palets=line.palets,piezas=sum(v or 0 for v in pieces),peso_mt=sum(theoretical_weights(line),Decimal(0))/1000,
            id_palet_mixto=line.id_palet_mixto,responsable=user.username,observaciones=f'Unidad {ticket.id} · peso teórico de remisiones')
        try:movement=crud.registrar_recepcion(db,body,usuario=user.username,commit=False)
        except ValueError as exc:raise HTTPException(422,str(exc))
        movement.fecha=data.fecha_entrada
        if data.hora_entrada:movement.hora=data.hora_entrada
        retained[index]=movement.id;new_ids.append(movement.id)
    ids=[retained[i] for i in range(len(data.lineas))]
    if old:
        removed=set(old.data['movimientos'])-set(ids)
        if removed:db.query(models.WeighTicketReceipt).filter(models.WeighTicketReceipt.ticket_id==ticket.id,models.WeighTicketReceipt.movement_id.in_(removed)).delete(synchronize_session=False)
        old.data={'movimientos':ids,'lineas':[line.model_dump(mode='json') for line in data.lineas]}
    else:db.add(models.UnitReceiptConfirmation(ticket_id=ticket.id,data={'movimientos':ids,'lineas':[line.model_dump(mode='json') for line in data.lineas]},created_by=user.username))
    data.recepciones_ids=ids
    for key in new_ids:db.add(models.WeighTicketReceipt(movement_id=key,ticket_id=ticket.id,created_by=user.username))
    ticket.data=data.model_dump(mode='json');ticket.revision+=1;ticket.updated_by=user.username
    db.add(models.WeighTicketRevision(ticket_id=ticket.id,revision=ticket.revision,data=ticket.data,changed_by=user.username))
    db.commit()
