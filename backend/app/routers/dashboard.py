"""Read-only operational overview. Stock is shared across operations, as in the ledger."""
from datetime import date
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, union_all
from sqlalchemy.orm import Session
from ..database import get_db
from ..security import get_current_user
from ..access import profile
from ..models import InventoryMovement as M, Warehouse, Product, WeighTicket, WeighTicketCancellation
from ..weighbridge import SCALE_REQUIRED

router = APIRouter(prefix='/dashboard', tags=['Resumen'])


def overview(db, desde, hasta, bodega=None, operacion=None):
    if desde > hasta or (hasta-desde).days > 366:
        raise HTTPException(422, 'Selecciona un periodo de hasta 367 días, con inicio anterior al fin.')
    valid = db.query(M).filter(M.estado == 'VALIDO', ~M.id.like('SYS-SHARED-%'))
    period = valid.filter(M.fecha >= desde, M.fecha <= hasta)
    if operacion:
        period = period.filter(M.folio_operacion == operacion)
    if bodega:
        period = period.filter((M.bodega_origen_id == bodega) | (M.bodega_destino_id == bodega))
    packing = period.filter(M.tipo_movimiento == 'CARGA A BUQUE').with_entities(
        M.folio_operacion, M.bodega_destino_id, M.folio_producto,
        func.sum(M.palets), func.sum(M.peso_mt)).group_by(
        M.folio_operacion, M.bodega_destino_id, M.folio_producto).order_by(
        M.folio_operacion, M.bodega_destino_id, M.folio_producto).all()
    daily = period.with_entities(M.fecha, M.tipo_movimiento,
        func.sum(M.peso_mt), func.sum(M.palets)).filter(
        M.tipo_movimiento.in_(['RECEPCION BODEGA', 'CARGA A BUQUE'])).group_by(
        M.fecha, M.tipo_movimiento).order_by(M.fecha).all()
    series = {}
    received = loaded = received_pallets = loaded_pallets = 0
    for day, kind, weight, pallets in daily:
        key = 'recibido' if kind == 'RECEPCION BODEGA' else 'cargado'
        row = series.setdefault(str(day), {'fecha': str(day), 'recibido': 0, 'cargado': 0})
        row[key] = weight or 0
        if key == 'recibido':
            received += weight or 0
            received_pallets += pallets or 0
        else:
            loaded += weight or 0
            loaded_pallets += pallets or 0
    # Two legs keep transfers neutral globally and preserve adjustments. No operation filter:
    # warehouses hold shared physical stock, rather than separate stock per voyage.
    closing = valid.filter(M.fecha <= hasta)
    legs = union_all(closing.with_entities(M.bodega_destino_id.label('location'),
        M.folio_producto.label('product'), M.peso_mt.label('weight'), M.palets.label('pallets')).statement,
        closing.with_entities(M.bodega_origen_id, M.folio_producto, -M.peso_mt, -M.palets).statement).subquery()
    balances = db.query(Warehouse.code, Warehouse.name, Warehouse.type, Product.code, Product.name_es,
        func.sum(legs.c.weight), func.sum(legs.c.pallets)).join(
        legs, legs.c.location == Warehouse.code).join(Product, Product.code == legs.c.product)
    if bodega:
        balances = balances.filter(Warehouse.code == bodega)
    balances = balances.group_by(Warehouse.code, Warehouse.name, Warehouse.type, Product.code, Product.name_es).all()
    warehouses, products = {}, {}
    for code, name, kind, pcode, pname, weight, pallets in balances:
        w = warehouses.setdefault(code, {'code': code, 'name': name, 'type': kind, 'peso_mt': 0, 'palets': 0})
        p = products.setdefault(pcode, {'code': pcode, 'name': pname, 'peso_mt': 0, 'palets': 0})
        for row in (w, p):
            row['peso_mt'] += weight or 0
            row['palets'] += pallets or 0
    tickets = db.query(WeighTicket.data).filter(WeighTicket.fecha >= desde, WeighTicket.fecha <= hasta,
        ~db.query(WeighTicketCancellation).filter(WeighTicketCancellation.ticket_id == WeighTicket.id).exists())
    if bodega:
        tickets = tickets.filter(WeighTicket.data['bodega'].as_string() == bodega)
    if operacion:
        tickets = tickets.filter(WeighTicket.data['operacion'].as_string() == operacion)
    balance = dict(neto_kg=Decimal(0), remision_kg=Decimal(0), comparados=0, alertas=0)
    pending = units = 0
    for (data,) in tickets.yield_per(500):
        units += 1
        if all(data.get(k) not in (None, '') for k in ('peso_neto_kg', 'peso_remisiones_kg')):
            net, rem = Decimal(str(data['peso_neto_kg'])), Decimal(str(data['peso_remisiones_kg']))
            balance['neto_kg'] += net
            balance['remision_kg'] += rem
            balance['comparados'] += 1
            balance['alertas'] += abs(net - rem) > 500
        pending += any(data.get(key) is None or data.get(key) == '' for key in SCALE_REQUIRED)
    recent = period.order_by(M.fecha.desc(), M.hora.desc(), M.id.desc()).limit(6).all()
    return {'desde': desde, 'hasta': hasta, 'recibido_mt': received, 'cargado_mt': loaded,
        'recibido_palets': received_pallets, 'cargado_palets': loaded_pallets,
        'pesaje': balance, 'unidades': units, 'bascula_pendiente': pending, 'packing': [dict(operacion=op, buque=ship, producto=product, palets=count, peso_mt=mt)
                    for op, ship, product, count, mt in packing],
        'serie': list(series.values()),
        'ubicaciones': sorted(warehouses.values(), key=lambda w: (-w['peso_mt'], w['code'])),
        'productos': sorted(products.values(), key=lambda p: (-p['peso_mt'], p['code'])),
        'recientes': [{'id': m.id, 'fecha': m.fecha, 'tipo': m.tipo_movimiento,
            'producto': m.folio_producto, 'origen': m.bodega_origen_id, 'destino': m.bodega_destino_id,
            'peso_mt': m.peso_mt, 'palets': m.palets} for m in recent]}


@router.get('')
def get_overview(desde: date, hasta: date, bodega: str | None = None, operacion: str | None = None,
                 db: Session = Depends(get_db), user=Depends(get_current_user)):
    if profile(db, user):
        raise HTTPException(403, 'El resumen general requiere un perfil sin restricción de operación.')
    return overview(db, desde, hasta, bodega, operacion)
