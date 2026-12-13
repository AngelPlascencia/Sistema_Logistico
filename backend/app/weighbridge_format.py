"""The supplied 21-column layout, with data isolated from the clean template."""
from copy import copy
from datetime import time
from decimal import Decimal

DAYS=('LUNES','MARTES','MIERCOLES','JUEVES','VIERNES','SABADO','DOMINGO')
MONTHS=('ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE')

def spanish_date(value):
 return f'{DAYS[value.weekday()]} {value.day} DE {MONTHS[value.month-1]} DE {value.year}'

def header_value(captures,key,explicit):
 if explicit:return explicit
 values={getattr(c,key) for c in captures if getattr(c,key)}
 return next(iter(values)) if len(values)==1 else ''

def populate_sheet(sheet,captures,document_date,lugar,ubicacion,empresa,safe_cell,remittance_total):
 # Preserve header merges, widths, colors, fonts and logo from the supplied workbook.
 body_styles=[copy(sheet.cell(4,c)._style) for c in range(1,22)]
 time_styles=[copy(sheet.cell(6,c)._style) for c in range(1,22)]
 totals_styles=[copy(sheet.cell(19,c)._style) for c in range(1,22)]
 template_heights={r:sheet.row_dimensions[r].height for r in range(4,19)}
 for merged in list(sheet.merged_cells.ranges):
  if merged.min_row>=4:sheet.unmerge_cells(str(merged))
 for row in sheet.iter_rows(min_row=4):
  for cell in row:cell.value=None
 for addr,value in [('J1',header_value(captures,'lugar',lugar)),('J2',spanish_date(document_date)),('O1',header_value(captures,'ubicacion',ubicacion)),('O2',header_value(captures,'empresa',empresa))]:safe_cell(sheet[addr],value)
 total_row=max(19,len(captures)+4)
 # The source reserves 15 rows. Extra rows extend the same table; no old TOTAL remains.
 for row in range(4,total_row):
  for col,style in enumerate(body_styles,1):sheet.cell(row,col)._style=copy(style)
  for col in (4,6):sheet.cell(row,col)._style=copy(time_styles[col-1] if row>=6 else body_styles[col-1])
  sheet.row_dimensions[row].height=template_heights.get(row)
 for row,capture in enumerate(captures,4):
  description=capture.producto or ', '.join(x.producto for x in capture.lineas)
  values=[capture.numero_unidad,capture.folio_bascula,capture.fecha_entrada,capture.hora_entrada,capture.fecha_salida,capture.hora_salida,capture.placas,capture.origen_destino,capture.transportista,capture.conductor,capture.cliente_proveedor,description,capture.peso_bruto_kg,'KG',capture.peso_tara_kg,'KG',capture.peso_neto_kg,'KG',remittance_total(capture),'KG',capture.observaciones]
  if values[18] is None:values[18]='-'
  for col,value in enumerate(values,1):
   if isinstance(value,time) and sheet.cell(row,col).number_format=='General':value=value.strftime('%H:%M')
   safe_cell(sheet.cell(row,col),value)
 for col,style in enumerate(totals_styles,1):sheet.cell(total_row,col)._style=copy(style)
 sheet.row_dimensions[total_row].height=18
 sheet.merge_cells(start_row=total_row,start_column=1,end_row=total_row,end_column=12)
 safe_cell(sheet.cell(total_row,1),'TOTAL')
 for col,attr in ((13,'peso_bruto_kg'),(15,'peso_tara_kg'),(17,'peso_neto_kg'),(19,'peso_remisiones_kg')):
  values=[remittance_total(c) if attr=='peso_remisiones_kg' else getattr(c,attr) for c in captures]
  known=[v for v in values if v is not None]
  value=(sum(known,Decimal(0)) if known else None) if attr=='peso_remisiones_kg' else sum(values,Decimal(0)) if all(v is not None for v in values) else None
  sheet.cell(total_row,col).value=value
  safe_cell(sheet.cell(total_row,col+1),'KG')
 sheet.print_area=f'A1:U{total_row}'
 sheet.print_title_rows='1:3'
 sheet.freeze_panes=None;sheet.auto_filter.ref=None
 sheet.page_setup.orientation='landscape';sheet.page_setup.paperSize=sheet.PAPERSIZE_LETTER
 sheet.page_setup.fitToWidth=1;sheet.page_setup.fitToHeight=0
 sheet.sheet_properties.pageSetUpPr.fitToPage=True
 return total_row

def cache_total_formulas(content,total_row):
 """Store known SUM formulas with their calculated values for Excel, PDF and offline preview."""
 from io import BytesIO
 from zipfile import ZipFile,ZIP_DEFLATED
 from xml.etree import ElementTree as ET
 ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
 ET.register_namespace('',ns)
 output=BytesIO()
 with ZipFile(BytesIO(content)) as source,ZipFile(output,'w',ZIP_DEFLATED) as target:
  for item in source.infolist():
   data=source.read(item.filename)
   if item.filename=='xl/worksheets/sheet1.xml':
    root=ET.fromstring(data)
    for column in ('M','O','Q','S'):
     cell=root.find(f'.//{{{ns}}}c[@r="{column}{total_row}"]')
     if cell is None:continue
     cached=cell.find(f'{{{ns}}}v')
     if cached is not None and cached.text:
      formula=ET.Element(f'{{{ns}}}f');formula.text=f'SUM({column}4:{column}{total_row-1})';cell.insert(0,formula)
    data=ET.tostring(root,encoding='utf-8',xml_declaration=True)
   target.writestr(item,data)
 return output.getvalue()
