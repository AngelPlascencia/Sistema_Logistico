"""Floor plans are descriptive: they never reserve or write inventory stock."""
from collections import Counter
import re
from math import floor
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator


class Geometry(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)
    ancho_m: float = Field(gt=0, le=1000)
    largo_m: float = Field(gt=0, le=1000)
    margen_m: float = Field(default=.5, ge=0, le=50)
    separacion_m: float = Field(default=.1, ge=0, le=20)
    celda_ancho_m: float = Field(default=1.2, gt=0, le=50)
    celda_largo_m: float = Field(default=1.2, gt=0, le=50)

    @model_validator(mode='after')
    def valid_grid(self):
        try:
            rows, cols = grid(self)
        except OverflowError:
            raise ValueError('La retícula admite hasta 20000 celdas. Aumenta el tamaño de celda.')
        if rows < 1 or cols < 1:
            raise ValueError('No cabe una celda con esas medidas y márgenes.')
        if rows * cols > 20000:
            raise ValueError('La retícula admite hasta 20000 celdas. Aumenta el tamaño de celda.')
        return self


class PlanItem(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)
    id: str = Field(min_length=1, max_length=80, pattern=r'^[a-zA-Z0-9_-]+$')
    tipo: Literal['PALET', 'ESPECIAL', 'OBJETO']
    movimiento_id: str | None = Field(default=None, max_length=100)
    nombre: str = Field(default='', max_length=180)
    color: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    ancho_m: float = Field(gt=0, le=1000)
    largo_m: float = Field(gt=0, le=1000)
    alto_m: float | None = Field(default=None, gt=0, le=100)
    cantidad: float = Field(default=1, gt=0, le=1)
    fila: int = Field(default=0, ge=0, le=20000)
    columna: int = Field(default=0, ge=0, le=20000)
    x_m: float = Field(default=0, ge=0, le=1000)
    y_m: float = Field(default=0, ge=0, le=1000)

    @model_validator(mode='after')
    def source(self):
        if self.tipo != 'OBJETO' and not self.movimiento_id:
            raise ValueError('Cada palet debe vincularse con un movimiento de entrada.')
        if self.tipo == 'OBJETO' and self.movimiento_id:
            raise ValueError('Los obstáculos no representan stock. Usa un palet para carga inventariada.')
        return self


class FloorPlan(BaseModel):
    model_config = ConfigDict(extra='forbid')
    geometria: Geometry
    colores: dict[str,str] = Field(default_factory=dict, max_length=1000)

    @model_validator(mode='after')
    def valid_colors(self):
        if any(len(key)>300 or not re.fullmatch(r'#[0-9a-fA-F]{6}',value) for key,value in self.colores.items()):
            raise ValueError('La paleta del croquis no es válida.')
        return self

    elementos: list[PlanItem] = Field(default_factory=list, max_length=5000)


def grid(g):
    return (floor((g.largo_m-2*g.margen_m+g.separacion_m+1e-8)/(g.celda_largo_m+g.separacion_m)),
            floor((g.ancho_m-2*g.margen_m+g.separacion_m+1e-8)/(g.celda_ancho_m+g.separacion_m)))


def rectangle(item, g):
    if item.tipo == 'PALET':
        return (g.margen_m+item.columna*(g.celda_ancho_m+g.separacion_m),
                g.margen_m+item.fila*(g.celda_largo_m+g.separacion_m), item.ancho_m, item.largo_m)
    return item.x_m, item.y_m, item.ancho_m, item.largo_m


def intersect(a, b, gap=0):
    x,y,w,h=a; bx,by,bw,bh=b
    return x < bx+bw+gap-1e-7 and bx < x+w+gap-1e-7 and y < by+bh+gap-1e-7 and by < y+h+gap-1e-7


def validate_geometry(plan):
    g=plan.geometria; rows,cols=grid(g); ids=set(); cells=set(); boxes=[]
    for item in plan.elementos:
        if item.id in ids: raise ValueError('Identificador de elemento duplicado.')
        ids.add(item.id)
        if item.tipo == 'PALET':
            if item.fila>=rows or item.columna>=cols: raise ValueError('Palet fuera de la retícula.')
            if item.ancho_m>g.celda_ancho_m+1e-7 or item.largo_m>g.celda_largo_m+1e-7:
                raise ValueError('El palet supera las medidas de celda. Ajusta la retícula o su orientación.')
            cell=(item.fila,item.columna)
            if cell in cells: raise ValueError('Hay dos palets en la misma celda.')
            cells.add(cell)
        box=rectangle(item,g); x,y,w,h=box
        if x<g.margen_m-1e-7 or y<g.margen_m-1e-7 or x+w>g.ancho_m-g.margen_m+1e-7 or y+h>g.largo_m-g.margen_m+1e-7:
            raise ValueError('Hay elementos fuera de los márgenes de la ubicación.')
        boxes.append((box,item.id))
    active=[]
    for box,item_id in sorted(boxes,key=lambda pair:pair[0][0]):
        active=[(b,i) for b,i in active if b[0]+b[2]+g.separacion_m>box[0]+1e-7]
        if any(intersect(box,b,g.separacion_m) for b,_ in active):
            raise ValueError('Hay elementos superpuestos o sin la separación requerida.')
        active.append((box,item_id))


def assigned(items):
    totals=Counter()
    for item in items:
        if item.tipo!='OBJETO': totals[item.movimiento_id]+=item.cantidad
    return totals
