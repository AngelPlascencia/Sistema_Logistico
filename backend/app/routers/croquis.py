from collections import Counter
from datetime import date, timedelta
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import or_, text
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import Warehouse, Product, InventoryMovement, SpatialPlan, SpatialPlanRevision
from ..security import get_current_user, require_roles
from ..spatial import FloorPlan, assigned, grid, validate_geometry

router=APIRouter(prefix='/croquis',tags=['Croquis'])
writer=require_roles('ADMIN','SUPERVISOR','OPERADOR')


class SavePlan(BaseModel):
    model_config=ConfigDict(extra='forbid')
    revision: int=Field(ge=0)
    data: FloorPlan


def location(db,code,lock=False):
    q=db.query(Warehouse).filter(Warehouse.code==code)
    row=(q.with_for_update() if lock else q).first()
    if not row: raise HTTPException(404,'Ubicación inexistente.')
    return row


def inventory(db,code):
    # Same stable ledger view used by inventory; no plan affects this result.
    rows=db.execute(text('SELECT producto_id,id_palet_mixto,stock_palets,stock_piezas,stock_peso_mt FROM v_stock_disponible WHERE bodega_id=:code'),{'code':code}).mappings().all()
    return {(r['producto_id'],r['id_palet_mixto'] or ''):r for r in rows}


def entries(db,code):
    return db.query(InventoryMovement).filter(InventoryMovement.bodega_destino_id==code,
        InventoryMovement.estado=='VALIDO',InventoryMovement.palets>0).order_by(InventoryMovement.fecha,InventoryMovement.created_at,InventoryMovement.id).all()


def key(m): return m.folio_producto,m.id_palet_mixto or ''


def snapshot(db,code):
    warehouse=location(db,code); row=db.get(SpatialPlan,code)
    plan=FloorPlan.model_validate(row.data) if row else None
    items=plan.elementos if plan else []
    sources=entries(db,code); by_id={m.id:m for m in sources}; stocks=inventory(db,code)
    placed=assigned(items); by_product=Counter()
    invalid=[]
    for item in items:
        if item.tipo=='OBJETO': continue
        source=by_id.get(item.movimiento_id)
        if source: by_product[key(source)]+=item.cantidad
        else: invalid.append(item.id)
    products={p.code:p for p in db.query(Product).all()}
    breakdown=[]
    for k,r in stocks.items():
        count=float(r['stock_palets']); used=by_product[k]; product=products.get(k[0])
        if count<=0 and not used: continue
        breakdown.append({'producto':k[0],'nombre':product.name_es if product else k[0],
            'mixto':k[1],'stock_palets':count,'ubicados':used,'pendientes':max(0,count-used),
            'retirar':max(0,used-count),'peso_mt':float(r['stock_peso_mt'])})
    # Even a group whose stock view disappeared must be explicitly reconciled.
    for k,used in by_product.items():
        if k not in stocks:
            breakdown.append({'producto':k[0],'nombre':k[0],'mixto':k[1],'stock_palets':0,
                'ubicados':used,'pendientes':0,'retirar':used,'peso_mt':0})
    source_rows=[]
    for m in sources:
        p=products.get(m.folio_producto); k=key(m)
        available=max(0,min(float(m.palets)-placed[m.id],float(stocks.get(k,{}).get('stock_palets',0))-by_product[k]))
        source_rows.append({'id':m.id,'fecha':m.fecha,'operacion':m.folio_operacion,'producto':m.folio_producto,
            'nombre':p.name_es if p else m.folio_producto,'mixto':m.id_palet_mixto or '',
            'palets':float(m.palets),'ubicados':placed[m.id],'disponibles':available,
            'ancho_m':float(p.ancho_m) if p and p.ancho_m else None,
            'largo_m':float(p.largo_m) if p and p.largo_m else None,
            'alto_m':float(p.alto_m) if p and p.alto_m else None})
    since=date.today()-timedelta(days=29)
    recent=db.query(InventoryMovement).filter(InventoryMovement.estado=='VALIDO',InventoryMovement.fecha>=since,
        InventoryMovement.fecha<=date.today(),or_(InventoryMovement.bodega_origen_id==code,InventoryMovement.bodega_destino_id==code)).all()
    area=plan.geometria.ancho_m*plan.geometria.largo_m if plan else 0
    usable=(plan.geometria.ancho_m-2*plan.geometria.margen_m)*(plan.geometria.largo_m-2*plan.geometria.margen_m) if plan else 0
    occupied=sum(i.ancho_m*i.largo_m for i in items)
    return {'ubicacion':{'code':warehouse.code,'name':warehouse.name,'type':warehouse.type,'active':warehouse.active},
        'revision':row.revision if row else 0,'data':row.data if row else None,
        'updated_by':row.updated_by if row else None,'updated_at':row.updated_at if row else None,
        'entradas':source_rows,'stock':breakdown,'elementos_sin_entrada_valida':invalid,
        'estadisticas':{'area_m2':area,'area_util_m2':usable,'ocupada_m2':occupied,
            'libre_m2':max(0,usable-occupied),'ocupacion_pct':occupied/usable*100 if usable else 0,
            'celdas':grid(plan.geometria)[0]*grid(plan.geometria)[1] if plan else 0,
            'stock_palets':sum(float(r['stock_palets']) for r in stocks.values()),
            'peso_mt':sum(float(r['stock_peso_mt']) for r in stocks.values()),
            'entradas_30d':sum(float(m.palets) for m in recent if m.bodega_destino_id==code),
            'salidas_30d':sum(float(m.palets) for m in recent if m.bodega_origen_id==code)}}


@router.get('/{code}')
def get_plan(code:str,db:Session=Depends(get_db),user=Depends(get_current_user)):
    return snapshot(db,code)


@router.put('/{code}')
def save_plan(code:str,body:SavePlan,db:Session=Depends(get_db),user=Depends(writer)):
    warehouse=location(db,code,lock=True)
    if not warehouse.active: raise HTTPException(422,'La ubicación está inactiva; el croquis queda disponible para consulta.')
    row=db.get(SpatialPlan,code)
    if body.revision!=(row.revision if row else 0):
        raise HTTPException(409,'Otra persona actualizó el croquis. Recarga para ver la revisión más reciente antes de editar.')
    try: validate_geometry(body.data)
    except ValueError as exc: raise HTTPException(422,str(exc))
    by_id={m.id:m for m in entries(db,code)}; totals=assigned(body.data.elementos); by_product=Counter()
    for source_id,count in totals.items():
        m=by_id.get(source_id)
        if not m: raise HTTPException(422,'Retira del croquis los palets de entradas anuladas o de otra ubicación.')
        if count>float(m.palets)+1e-7: raise HTTPException(422,'Los palets ubicados superan los de su movimiento de entrada.')
        by_product[key(m)]+=count
    stocks=inventory(db,code)
    for k,count in by_product.items():
        if count>float(stocks.get(k,{}).get('stock_palets',0))+1e-7:
            raise HTTPException(422,f'Hay palets por retirar de {k[0]}. Selecciona sus posiciones y retíralos antes de guardar.')
    data=body.data.model_dump(mode='json'); revision=body.revision+1
    if row:
        row.data=data; row.revision=revision; row.updated_by=user.username
    else: db.add(SpatialPlan(warehouse_code=code,data=data,revision=revision,updated_by=user.username))
    db.add(SpatialPlanRevision(warehouse_code=code,revision=revision,data=data,changed_by=user.username))
    db.commit()
    return snapshot(db,code)
