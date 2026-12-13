from openpyxl import Workbook
from datetime import date,time
from pathlib import Path
import sys
sys.path.insert(0,'backend')
from app.weighbridge_import import HEADERS
from app.excel_import import SPECS
out=Path(sys.argv[1] if len(sys.argv)>1 else '/tmp/alfaro-offline-excel');out.mkdir(exist_ok=True)
for net,label in [(2000,'first'),(2500,'changed')]:
 b=Workbook();s=b.active;s.title='INVENTARIO BASCULA';s['J1']='PUERTO';s['O1']='Bodega 1';s['O2']='EMPRESA'
 for i,h in enumerate(HEADERS,1):s.cell(3,i,h)
 row=[1,99991,date(2026,11,8),time(8),date(2026,11,8),time(10),'PLACA-'+label,'ORIGEN','N/A','CHOFER','CLIENTE','FRIJOL',net+1000,'KG',1000,'KG',net,'KG',net,'KG','CAJA']
 for i,v in enumerate(row,1):s.cell(4,i,v)
 b.save(out/('scale-'+label+'.xlsx'))
for qty,label in [(5,'first'),(7,'changed')]:
 b=Workbook();b.remove(b.active)
 for name,header,table,columns in SPECS:
  s=b.create_sheet(name)
  for i,h in enumerate(columns,1):s.cell(header,i,h)
  values={'products':['PRD-OFF','Frijol offline','','REGULAR','',40,1,'SI','PIEZAS',''], 'warehouses':['ALM-OFF','Bodega offline','ALMACEN','SI',''], 'operations':['OP-OFF','Buque offline',date(2026,11,8),'','ADMIN','ACTIVA','Muelle',''], 'inventory_movements':['MOV-OFF',date(2026,11,8),time(8),'OP-OFF','RECEPCION BODEGA','','ALM-OFF','PRD-OFF','',qty,qty*40,qty,'ADMIN','','VALIDO','','ADMIN']}.get(table)
  if values:
   for i,v in enumerate(values,1):s.cell(header+1,i,v)
 b.save(out/('inventory-'+label+'.xlsm'))
# Macro extension is accepted as a container; no VBA is executed or needed.

from openpyxl import load_workbook
from openpyxl.utils.datetime import CALENDAR_MAC_1904
book=load_workbook(out/'scale-first.xlsx');book.epoch=CALENDAR_MAC_1904;book.save(out/'scale-1904.xlsx')
book=load_workbook(out/'inventory-first.xlsm');book['PRODUCTOS']['B6']='=UPPER("FRIJOL")';book.save(out/'formula.xlsm')
book=load_workbook(out/'inventory-first.xlsm');s=book['PRODUCTOS']
for row,values in [(7,['PRD-MIX','Mixto offline','','MIXTO','',40,1,'SI','PIEZAS','']),(8,['PRD-COMP','Componente offline','','REGULAR','',40,1,'SI','PIEZAS',''])]:
 for col,value in enumerate(values,1):s.cell(row,col,value)
s=book['MOVIMIENTOS']
for col,value in enumerate(['MOV-MIX',date(2026,11,8),time(8),'OP-OFF','RECEPCION BODEGA','','ALM-OFF','PRD-MIX','MIX-001',1,40,1,'ADMIN','','VALIDO','','ADMIN'],1):s.cell(6,col,value)
s=book['DETALLE_MIXTOS']
for col,value in enumerate(['DETAIL-MIX','OP-OFF','PRD-MIX','MIX-001','PRD-COMP','Componente',40,1,'ADMIN','','SI',''],1):s.cell(5,col,value)
book.save(out/'inventory-mixed.xlsm')
book=load_workbook(out/'scale-first.xlsx');book.active['D4']=time(1,15);book.active['F4']=time(3,45);book.save(out/'scale-jornada.xlsx');book.active['D4'].number_format='hh:mm AM/PM';book.active['F4'].number_format='hh:mm AM/PM';book.save(out/'scale-explicit.xlsx')

# Default auto mode must resolve a reversed 12-hour exit, including later rows.
book=load_workbook(out/'scale-first.xlsx');sheet=book.active
for row in range(4,14):
 for col in range(1,22):sheet.cell(row,col,sheet.cell(4,col).value)
 sheet.cell(row,2,99991+row-4)
 sheet.cell(row,4,time(10));sheet.cell(row,6,time(1,15))
book.save(out/'scale-auto-hours.xlsx')
book=load_workbook(out/'scale-first.xlsx');sheet=book.active;sheet['D4']=time(10);sheet['F4']=time(1,15);sheet['D4'].number_format='hh:mm AM/PM';sheet['F4'].number_format='hh:mm AM/PM';book.save(out/'scale-auto-explicit-invalid.xlsx')
book=load_workbook(out/'scale-first.xlsx');book.active['D4']=time(23);book.active['F4']=time(1);book.save(out/'scale-auto-impossible.xlsx')

# Sanitized Excel-table headers and a 128-unit, three-page layout.
book=load_workbook(out/'scale-first.xlsx');sheet=book.active
for row in range(4,132):
 for col in range(1,22):sheet.cell(row,col,sheet.cell(4,col).value)
 sheet.cell(row,1,row-3);sheet.cell(row,2,100000+row)
for cell,label in [('A3','Nº UNIDAD'),('P3','UNIDAD2'),('R3','UNIDAD3'),('T3','UNIDAD4')]:sheet[cell]=label
sheet['A132']='TOTAL';sheet['Q132']='=SUM(Q4:Q131)';sheet['A173']='Firma';sheet.print_area='A1:U137'
book.save(out/'scale-table-headers.xlsx')
sheet['B33']=11540;sheet['C33']=date(2026,11,2);sheet['E33']=date(2026,10,31);sheet['D33']=time(8,57);sheet['F33']=time(4,33);book.save(out/'scale-table-invalid-date.xlsx')
sheet['E33']=date(2026,11,2);sheet['M3']='PESO TARA';sheet['O3']='PESO BRUTO';book.save(out/'scale-table-swapped-headers.xlsx')
