"""Printable local workbooks with repeated headers and escaped user values."""
from datetime import date, datetime, time
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A3, letter, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, LongTable, TableStyle, Paragraph, Image, PageBreak, Spacer


def display(cell):
    value=cell.value
    if value is None:return ''
    if isinstance(value,(date,datetime)):return value.strftime('%d/%m/%Y')
    if isinstance(value,time):return value.strftime('%H:%M')
    if isinstance(value,(int,float,Decimal)):
        return f'{value:,.3f}'.rstrip('0').rstrip('.') if '#,##' in cell.number_format else str(value)
    return str(value)


def printable_workbook(xlsx):
    book=load_workbook(BytesIO(xlsx),data_only=True);output=BytesIO();is_scale=book.active.title=='INVENTARIO BASCULA';page=landscape(letter if is_scale else A3);margin=20
    doc=SimpleDocTemplate(output,pagesize=page,leftMargin=margin,rightMargin=margin,
        topMargin=margin,bottomMargin=28,title='Inventario',author='ALFARO MARINE')
    body=ParagraphStyle('cell',fontName='Helvetica',fontSize=6,leading=7.5,alignment=1)
    bold=ParagraphStyle('bold',parent=body,fontName='Helvetica-Bold')
    title=ParagraphStyle('title',parent=bold,fontSize=12,leading=16,alignment=0)
    elements=[]
    for index,sheet in enumerate(book):
        if is_scale and index==0:
            from .weighbridge_print_layout import scale_pages
            for printed in scale_pages(sheet):
                if elements:elements.append(PageBreak())
                elements.append(printed)
            continue
        if elements:elements.extend([PageBreak(),Paragraph(escape(sheet.title),title),Spacer(1,10)])
        last=sheet.max_row
        if sheet.print_area:last=int(str(sheet.print_area).split('$')[-1].strip("'"))
        count=sheet.max_column
        widths=[min(240,(sheet.column_dimensions[get_column_letter(c)].width or 12)*7+5) for c in range(1,count+1)]
        scale=(page[0]-2*margin)/sum(widths);widths=[w*scale for w in widths]
        data=[];styles=[('VALIGN',(0,0),(-1,-1),'MIDDLE'),('LEFTPADDING',(0,0),(-1,-1),2),
            ('RIGHTPADDING',(0,0),(-1,-1),2),('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4),
            ('GRID',(0,0),(-1,-1),.35,colors.HexColor('#64738F'))]
        for row in range(1,last+1):
            cells=[]
            for column in range(1,count+1):
                cell=sheet.cell(row,column)
                cells.append(Paragraph(escape(display(cell)).replace('\n','<br/>'),bold if cell.font.bold else body))
                if cell.fill.patternType=='solid' and cell.fill.fgColor.type=='rgb':
                    styles.append(('BACKGROUND',(column-1,row-1),(column-1,row-1),colors.HexColor('#'+cell.fill.fgColor.rgb[-6:])))
                if cell.font.color and cell.font.color.type=='rgb':
                    # Text color belongs in the Paragraph itself; white header fills require it.
                    color=cell.font.color.rgb[-6:]
                    style=ParagraphStyle('cell-color',parent=bold if cell.font.bold else body,textColor=colors.HexColor('#'+color))
                    cells[-1]=Paragraph(escape(display(cell)).replace('\n','<br/>'),style)
            data.append(cells)
        for merged in sheet.merged_cells.ranges:
            if merged.max_row<=last:styles.append(('SPAN',(merged.min_col-1,merged.min_row-1),(merged.max_col-1,merged.max_row-1)))
        if sheet._images:
            image=sheet._images[0];anchor=image.anchor._from;row,column=anchor.row,anchor.col
            for merged in sheet.merged_cells.ranges:
                if merged.min_row<=row+1<=merged.max_row and merged.min_col<=column+1<=merged.max_col:
                    row,column=merged.min_row-1,merged.min_col-1;break
            data[row][column]=Image(BytesIO(image._data()),width=180,height=38,kind='proportional')
        headers=int((sheet.print_title_rows or '1:1').split(':')[-1].replace('$',''))
        table=LongTable(data,colWidths=widths,repeatRows=min(headers,last),splitInRow=1,hAlign='LEFT');table.setStyle(TableStyle(styles));elements.append(table)
    def footer(canvas,document):
        if is_scale and document.page<=len(scale_pages(book.active)):return
        canvas.setFont('Helvetica',7);canvas.drawRightString(page[0]-margin,13,str(document.page))
    doc.build(elements,onFirstPage=footer,onLaterPages=footer);output.seek(0);return output
