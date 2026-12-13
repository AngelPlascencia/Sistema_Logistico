"""Local spreadsheet previews: values and a restricted style subset, never executable HTML."""
import re
from base64 import b64encode
from datetime import date, datetime, time
from io import BytesIO
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter, column_index_from_string


def rgb(color, default):
    value=color.rgb if color and color.type=='rgb' else None
    return '#'+value[-6:] if isinstance(value,str) and len(value) in (6,8) and all(c in '0123456789abcdefABCDEF' for c in value) else default


def display(cell):
    value=cell.value
    if value is None:return ''
    if isinstance(value,(datetime,date)):return value.strftime('%d/%m/%Y')
    if isinstance(value,time):return value.strftime('%H:%M')
    if isinstance(value,(int,float)):
        if '#,##' in cell.number_format:
            precision=6 if '000000' in cell.number_format else 3 if '000' in cell.number_format or '###' in cell.number_format else 2
            return f'{value:,.{precision}f}'.rstrip('0').rstrip('.')
        return str(value)
    return str(value)


def spreadsheet_preview(content, sheet_index=0, offset=0, limit=150):
    book=load_workbook(BytesIO(content),data_only=True)
    if sheet_index<0 or sheet_index>=len(book.worksheets):raise ValueError('Hoja inexistente.')
    sheet=book.worksheets[sheet_index];scale_layout=sheet.title=='INVENTARIO BASCULA' and sheet.max_column==21
    max_row,max_column=sheet.max_row,sheet.max_column
    if sheet.print_area:
        areas=re.findall(r'\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)',str(sheet.print_area))
        if areas:
            max_row=min(max_row,max(int(a[3]) for a in areas))
            max_column=min(max_column,max(column_index_from_string(a[2]) for a in areas))
    header=int((sheet.print_title_rows or '1:1').split(':')[-1].replace('$',''))
    header=min(header,max_row)
    first=header+offset+1;last=min(max_row,first+limit-1)
    row_indices=list(range(1,header+1))+list(range(first,last+1))
    merges=list(sheet.merged_cells.ranges);rows=[]
    for row in row_indices:
        cells=[]
        for col in range(1,max_column+1):
            merge=next((m for m in merges if m.min_row<=row<=m.max_row and m.min_col<=col<=m.max_col),None)
            if merge and (row!=merge.min_row or col!=merge.min_col):continue
            cell=sheet.cell(row,col)
            cells.append({'column':col,'value':display(cell),'colspan':merge.max_col-col+1 if merge else 1,
                'rowspan':merge.max_row-row+1 if merge else 1,'bold':bool(cell.font.bold),
                'align':cell.alignment.horizontal if cell.alignment.horizontal in ('left','right','center') else 'left',
                'fill':rgb(cell.fill.fgColor,'#ffffff') if cell.fill.patternType=='solid' else '#ffffff',
                'color':rgb(cell.font.color,'#18294f')})
            if scale_layout:
                from .weighbridge_print_layout import cell_text
                cells[-1]['value']=cell_text(cell)
                cells[-1].update(font_size=(cell.font.sz or 5)*8/3,wrap=bool(cell.alignment.wrap_text),height=sum(sheet.row_dimensions[r].height or sheet.sheet_format.defaultRowHeight for r in range(row,(merge.max_row if merge else row)+1))*8/3,borders=[bool(side and side.style) for side in (cell.border.top,cell.border.right,cell.border.bottom,cell.border.left)])
        rows.append({'index':row,'cells':cells,**({'height':(sheet.row_dimensions[row].height or sheet.sheet_format.defaultRowHeight)*8/3} if scale_layout else {})})
    images=[]
    if offset==0 or scale_layout:
        for image in sheet._images[:4]:
            value={'data':'data:image/png;base64,'+b64encode(image._data()).decode(),'width':min(image.width,240),'height':min(image.height,65)}
            if scale_layout and hasattr(image.anchor,'_from'):
                anchor=image.anchor;start=anchor._from;row,column=start.row+1,start.col+1
                merge=next((m for m in merges if m.min_row<=row<=m.max_row and m.min_col<=column<=m.max_col),None)
                min_col,min_row=(merge.min_col,merge.min_row) if merge else (column,row)
                value.update(row=min_row,column=min_col,left=sum(sheet.column_dimensions[get_column_letter(c)].width*15 for c in range(min_col,column))+start.colOff/12700*8/3,top=sum(sheet.row_dimensions[r].height or sheet.sheet_format.defaultRowHeight for r in range(min_row,row))*8/3+start.rowOff/12700*8/3,width=anchor.ext.cx/12700*8/3 if hasattr(anchor,'ext') else image.width,height=anchor.ext.cy/12700*8/3 if hasattr(anchor,'ext') else image.height)
            images.append(value)
    return {'layout':'scale' if scale_layout else 'generic','sheets':[{'index':i,'name':s.title} for i,s in enumerate(book)],'sheet':sheet_index,'name':sheet.title,
        'columns':[sheet.column_dimensions[get_column_letter(c)].width*15 if scale_layout else min(350,max(40,(sheet.column_dimensions[get_column_letter(c)].width or 12)*7)) for c in range(1,max_column+1)],
        'rows':rows,'images':images,'offset':offset,'limit':limit,'total':max(0,max_row-header)}
