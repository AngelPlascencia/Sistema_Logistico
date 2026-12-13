"""Weighbridge capture, exact allocations and the supplied 21-column workbook."""
from copy import copy
from datetime import date, time
from decimal import Decimal, ROUND_FLOOR
from io import BytesIO
from pathlib import Path
from typing import Annotated, Literal

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter
from openpyxl.styles import Font, PatternFill
from pydantic import BaseModel, ConfigDict, Field, model_validator

KG = Annotated[Decimal, Field(ge=0, le=10000000, decimal_places=3, allow_inf_nan=False)]
PositiveKG = Annotated[Decimal, Field(gt=0, le=10000000, decimal_places=3, allow_inf_nan=False)]
Short = Annotated[str, Field(max_length=180)]
GRAM = Decimal('0.001')


class LoadLine(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    producto: Annotated[str, Field(min_length=1, max_length=180)]
    producto_code: Short | None = None
    palets: int = Field(ge=1, le=1000)
    referencia_kg_palet: PositiveKG | None = None
    remision_kg_detalle: list[PositiveKG | None] = Field(default_factory=list,max_length=1000)
    id_palet_mixto: Short | None = None
    asignado_kg: KG | None = None
    piezas_por_palet: int | None = Field(default=None,ge=0,le=10000000)
    piezas_detalle: list[int | None] = Field(default_factory=list,max_length=1000)
    largo_m: PositiveKG | None = None
    ancho_m: PositiveKG | None = None
    alto_m: PositiveKG | None = None

    @model_validator(mode='after')
    def pieces(self):
        if self.remision_kg_detalle and len(self.remision_kg_detalle)!=self.palets:raise ValueError('El detalle de pesos debe contener una posición por palet.')
        if self.piezas_detalle and len(self.piezas_detalle)!=self.palets:raise ValueError('El detalle de piezas debe contener una posición por palet.')
        if any(p is not None and (p<0 or p>10000000) for p in self.piezas_detalle):raise ValueError('Revisa las piezas de cada palet.')
        return self


def theoretical_weights(line):
    return [line.remision_kg_detalle[i] if line.remision_kg_detalle and line.remision_kg_detalle[i] is not None else line.referencia_kg_palet for i in range(line.palets)]


def remittance_total(capture):
    if capture.peso_remisiones_kg is not None:return capture.peso_remisiones_kg
    values=[value for line in capture.lineas for value in theoretical_weights(line)]
    return sum(values,Decimal(0)) if values and all(v is not None for v in values) else None


def merchandise_pallets(capture):
    rows=[]
    for line in capture.lineas:
        for i,weight in enumerate(theoretical_weights(line)):
            rows.append({'palet':len(rows)+1,'producto':line.producto,'producto_code':line.producto_code,
                'teorico_kg':str(weight) if weight is not None else None,'asignado_kg':None,'asignado_mt':None,
                'piezas':line.piezas_detalle[i] if line.piezas_detalle and line.piezas_detalle[i] is not None else line.piezas_por_palet,
                **{key:str(getattr(line,key)) if getattr(line,key) else None for key in ['largo_m','ancho_m','alto_m']}})
    return rows


SCALE_REQUIRED={'folio_bascula':'folio de báscula','fecha_entrada':'fecha de entrada','hora_entrada':'hora de entrada',
    'fecha_salida':'fecha de salida','hora_salida':'hora de salida','placas':'placas','conductor':'conductor',
    'peso_bruto_kg':'peso bruto','peso_tara_kg':'tara','peso_neto_kg':'peso neto'}


def missing_scale_fields(capture):
    return [label for key,label in SCALE_REQUIRED.items() if getattr(capture,key) is None or getattr(capture,key)=='']


class WeighCapture(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    numero_unidad: int = Field(default=1, ge=1, le=999999)
    folio_bascula: Annotated[str, Field(max_length=80)] = ''
    fecha_entrada: date
    hora_entrada: time | None = None
    fecha_salida: date | None = None
    hora_salida: time | None = None
    placas: Annotated[str, Field(max_length=80)] = ''
    origen_destino: Short = ''
    transportista: Short = ''
    conductor: Short = ''
    cliente_proveedor: Short = ''
    producto: Short = ''
    peso_bruto_kg: KG | None = None
    peso_tara_kg: KG | None = None
    peso_neto_kg: PositiveKG | None = None
    peso_remisiones_kg: KG | None = None
    observaciones: Annotated[str, Field(max_length=2000)] = ''
    lugar: Short = ''
    ubicacion: Short = ''
    empresa: Short = ''
    operacion: Short | None = None
    bodega: Short | None = None
    metodo: Literal['PENDIENTE', 'IGUAL', 'PROPORCIONAL', 'MANUAL'] = 'PENDIENTE'
    lineas: list[LoadLine] = Field(default_factory=list, max_length=100)
    recepciones_ids: list[Annotated[str,Field(max_length=100)]] = Field(default_factory=list,max_length=100)
    fuente: Literal['MANUAL', 'FOTO'] = 'MANUAL'
    texto_ocr: Annotated[str, Field(max_length=30000)] = ''
    ocr_revisado: bool = False

    @model_validator(mode='after')
    def check_capture(self):
        if self.peso_bruto_kg is not None and self.peso_tara_kg is not None:
            net = self.peso_bruto_kg - self.peso_tara_kg
            if net <= 0:
                raise ValueError('El peso bruto debe ser mayor que la tara.')
            if self.peso_neto_kg is not None and self.peso_neto_kg != net:
                raise ValueError('El neto debe coincidir con bruto menos tara.')
            self.peso_neto_kg = net
        if self.fecha_salida and self.fecha_salida < self.fecha_entrada:
            raise ValueError('La salida no puede ser anterior a la entrada.')
        if (self.fecha_salida == self.fecha_entrada and self.hora_entrada and
                self.hora_salida and self.hora_salida < self.hora_entrada):
            raise ValueError('Revisa la hora o fecha de salida.')
        if sum(x.palets for x in self.lineas) > 5000:
            raise ValueError('Máximo 5000 palets por unidad.')
        if self.metodo != 'PENDIENTE' and not self.lineas:
            raise ValueError('Agrega los productos y palets para desglosar.')
        if self.metodo == 'IGUAL' and len(self.lineas) != 1:
            raise ValueError('El reparto igual requiere un solo producto; usa proporcional o manual para carga mixta.')
        if self.metodo == 'PROPORCIONAL' and any(any(v is None for v in theoretical_weights(x)) for x in self.lineas):
            raise ValueError('Falta el peso de referencia de un producto; captura la referencia o deja pendiente.')
        if self.metodo == 'MANUAL':
            if any(x.asignado_kg is None for x in self.lineas):
                raise ValueError('Captura el peso asignado de cada producto.')
            if self.peso_neto_kg is not None and sum(x.asignado_kg for x in self.lineas) != self.peso_neto_kg:
                raise ValueError('Los pesos asignados deben sumar exactamente el neto de báscula.')
        return self


def split_exact(total, weights):
    """Largest remainders at gram precision; deterministic and sum preserving."""
    units = int(total / GRAM)
    denominator = sum(weights)
    raw = [Decimal(units) * w / denominator for w in weights]
    base = [int(x.to_integral_value(rounding=ROUND_FLOOR)) for x in raw]
    remainder = units - sum(base)
    order = sorted(range(len(base)), key=lambda i: (-(raw[i] - base[i]), i))
    for i in order[:remainder]:
        base[i] += 1
    return [Decimal(x) * GRAM for x in base]


def allocation(capture):
    if capture.metodo == 'PENDIENTE' or capture.peso_neto_kg is None:
        return {'estado': 'PENDIENTE', 'neto_kg': str(capture.peso_neto_kg), 'productos': [], 'palets': [], 'mercancia': merchandise_pallets(capture)}
    lines = capture.lineas
    if capture.metodo == 'MANUAL':
        totals = [x.asignado_kg for x in lines]
    else:
        weights = [sum(theoretical_weights(x)) if capture.metodo == 'PROPORCIONAL' else Decimal(x.palets) for x in lines]
        totals = split_exact(capture.peso_neto_kg, weights)
    products, pallets = [], []
    for number, (line, total) in enumerate(zip(lines, totals), 1):
        products.append({'linea': number, 'producto': line.producto, 'palets': line.palets,
                         'asignado_kg': str(total), 'promedio_kg_palet': str((total / line.palets).quantize(GRAM))})
        for position,kg in enumerate(split_exact(total, theoretical_weights(line) if capture.metodo=='PROPORCIONAL' else [Decimal(1)] * line.palets)):
            pallets.append({'palet': len(pallets) + 1, 'producto': line.producto,
                            'producto_code': line.producto_code, 'asignado_kg': str(kg),
                            'teorico_kg':str(theoretical_weights(line)[position]) if theoretical_weights(line)[position] is not None else None,
                            'asignado_mt': str(kg / 1000),'piezas':line.piezas_detalle[position] if line.piezas_detalle and line.piezas_detalle[position] is not None else line.piezas_por_palet,
                            'largo_m':str(line.largo_m) if line.largo_m else None,'ancho_m':str(line.ancho_m) if line.ancho_m else None,'alto_m':str(line.alto_m) if line.alto_m else None})
    return {'estado': 'ASIGNADO', 'metodo': capture.metodo, 'neto_kg': str(capture.peso_neto_kg),
            'productos': products, 'palets': pallets}


def safe_cell(cell, value):
    cell.value = value
    if isinstance(value, str):
        cell.data_type = 's'  # Catalog/user input must never become an Excel formula.


def workbook(captures, document_date, lugar='', ubicacion='', empresa='', summaries=None):
    book = load_workbook(Path(__file__).parent / 'report_templates' / 'bascula.xlsx')
    sheet = book.active
    from .weighbridge_format import populate_sheet, cache_total_formulas
    total_row=populate_sheet(sheet,captures,document_date,lugar,ubicacion,empresa,safe_cell,remittance_total)
    detail = book.create_sheet('DESGLOSE POR PALET')
    detail.append(['UNIDAD','FOLIO BÁSCULA','PRODUCTO','PALET','PESO ASIGNADO KG','PESO ASIGNADO MT','MÉTODO','PIEZAS','LARGO M','ANCHO M','ALTO M','PESO TEÓRICO KG'])
    for capture in captures:
        result = allocation(capture)
        if result['estado'] == 'PENDIENTE':
            detail.append([capture.numero_unidad,capture.folio_bascula,capture.producto,None,None,None,'PENDIENTE'])
        for row in result['palets']:
            detail.append([capture.numero_unidad,capture.folio_bascula,row['producto'],row['palet'],
                           Decimal(row['asignado_kg']) if row.get('asignado_kg') is not None else None,Decimal(row['asignado_mt']) if row.get('asignado_mt') is not None else None,capture.metodo,row['piezas'],
                           Decimal(row['largo_m']) if row['largo_m'] else None,Decimal(row['ancho_m']) if row['ancho_m'] else None,Decimal(row['alto_m']) if row['alto_m'] else None,Decimal(row['teorico_kg']) if row.get('teorico_kg') is not None else None])
    for row in detail:
        for cell in row:
            if isinstance(cell.value,str):cell.data_type='s'
    for cell in detail[1]:
        cell.font=Font(color='FFFFFF',bold=True);cell.fill=PatternFill('solid',fgColor='1D3276')
    for col in 'ABCDEFG':detail.column_dimensions[col].width=25
    detail.freeze_panes='C2';detail.auto_filter.ref=detail.dimensions
    for row in detail.iter_rows(min_row=2):
        row[4].number_format='#,##0.000';row[5].number_format='#,##0.000000'
    detail.page_setup.orientation='landscape';detail.print_title_rows='1:1'
    if summaries is not None:add_unit_sheet(book,summaries)
    output=BytesIO();book.save(output)
    return BytesIO(cache_total_formulas(output.getvalue(),total_row))


UNIT_HEADERS=['Nº UNIDAD / MES','FOLIO BÁSCULA','FECHA ENTRADA','HORA ENTRADA','FECHAS DESCARGA','PLACAS','BODEGA','NETO BÁSCULA MT',
              'REMISIONES MT','PALETS DECLARADOS','PIEZAS DECLARADAS','PALETS DESCARGADOS','PIEZAS DESCARGADAS',
              'DESCARGADO MT','PROMEDIO BÁSCULA KG/PALET']
UNIT_KEYS=['numero_unidad','folio','fecha','hora','fechas_descarga','placas','bodega','neto_mt','remisiones_mt','palets_declarados',
           'piezas_declaradas','palets_descargados','piezas_descargadas','descargado_mt','promedio_bascula_kg']

def add_unit_sheet(book,summaries):
    sheet=book.create_sheet('UNIDADES RECIBIDAS');sheet.append(UNIT_HEADERS)
    for summary in summaries:
        values=[]
        for index,key in enumerate(UNIT_KEYS):
            value=summary.get(key)
            if index>=7 and value is not None:value=Decimal(str(value))
            values.append(value)
        sheet.append(values)
    for row in sheet:
        for cell in row:
            if isinstance(cell.value,str):cell.data_type='s'
            if cell.row==1:cell.font=Font(color='FFFFFF',bold=True);cell.fill=PatternFill('solid',fgColor='1D3276')
            elif cell.column>=8:cell.number_format='#,##0.###'
    for col in range(1,len(UNIT_HEADERS)+1):sheet.column_dimensions[get_column_letter(col)].width=22
    sheet.freeze_panes='C2';sheet.print_title_rows='1:1';sheet.page_setup.orientation='landscape';sheet.page_setup.fitToWidth=1
    if 'DESGLOSE POR PALET' not in book.sheetnames:
        detail=book.create_sheet('DESGLOSE POR PALET');detail.append(['UNIDAD','FOLIO BÁSCULA','PRODUCTO','PALET','PESO ASIGNADO KG','PESO ASIGNADO MT','PIEZAS','LARGO M','ANCHO M','ALTO M','PESO TEÓRICO KG'])
        for summary in summaries:
            for row in ((summary.get('desglose') or {}).get('palets') or (summary.get('desglose') or {}).get('mercancia',[])):
                detail.append([summary['numero_unidad'],summary['folio'],row['producto'],row['palet'],Decimal(row['asignado_kg']) if row.get('asignado_kg') is not None else None,Decimal(row['asignado_mt']) if row.get('asignado_mt') is not None else None,row.get('piezas'),
                    Decimal(row['largo_m']) if row.get('largo_m') else None,Decimal(row['ancho_m']) if row.get('ancho_m') else None,Decimal(row['alto_m']) if row.get('alto_m') else None,Decimal(row['teorico_kg']) if row.get('teorico_kg') is not None else None])
        for row in detail:
            for cell in row:
                if isinstance(cell.value,str):cell.data_type='s'
                if cell.row==1:cell.font=Font(color='FFFFFF',bold=True);cell.fill=PatternFill('solid',fgColor='1D3276')
        detail.freeze_panes='C2';detail.print_title_rows='1:1'
        for col in range(1,11):detail.column_dimensions[get_column_letter(col)].width=22
    return book
