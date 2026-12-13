"""Render the supplied scale sheet geometry without an office suite at runtime."""
from io import BytesIO
from copy import copy
from xml.sax.saxutils import escape
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import landscape, letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.lib.utils import ImageReader
from reportlab.platypus import Flowable

# Column widths in the supplied Excel use a 5.625-point base character. This print
# scale matches its landscape Letter layout; its Times family remains metric-compatible.
PRINT_SCALE=.8384

def cell_text(cell):
 from datetime import date,datetime,time
 from decimal import Decimal
 value=cell.value
 if value is None:return ''
 if isinstance(value,(date,datetime)):return value.strftime('%d/%m/%y')
 if isinstance(value,time):return value.strftime('%H:%M') if cell.number_format=='General' else f'{value.hour}:{value.minute:02d}'
 if isinstance(value,(int,float,Decimal)) and '#,##' in cell.number_format:
  if '.###' in cell.number_format:return f'{value:,.3f}'.rstrip('0').rstrip('.')
  from decimal import ROUND_HALF_UP
  return format(Decimal(str(value)).quantize(Decimal(1),rounding=ROUND_HALF_UP),',.0f')
 return str(value)

def source_color(color,default='#000000'):
 return '#'+color.rgb[-6:] if color and color.type=='rgb' and isinstance(color.rgb,str) else default

class ScalePage(Flowable):
 def __init__(self,sheet,body_rows):
  super().__init__();self.sheet=sheet;self.body_rows=body_rows;self.width=1;self.height=1
 def draw(self):pass
 def drawOn(self,canvas,x,y,_sW=0):
  sheet=self.sheet;canvas.saveState();canvas.resetTransforms()
  page=landscape(letter);left=sheet.page_margins.left*72;top=page[1]-sheet.page_margins.top*72
  raw=[sheet.column_dimensions[get_column_letter(c)].width*5.625 for c in range(1,22)]
  scale=min(PRINT_SCALE,(page[0]-left-sheet.page_margins.right*72)/sum(raw));widths=[w*scale for w in raw]
  xx=[left]
  for width in widths:xx.append(xx[-1]+width)
  rows=[1,2,3]+self.body_rows;heights=[(sheet.row_dimensions[r].height or sheet.sheet_format.defaultRowHeight)*scale for r in rows]
  yy=[top]
  for height in heights:yy.append(yy[-1]-height)
  positions={r:i for i,r in enumerate(rows)}
  for ri,row in enumerate(rows):
   for col in range(1,22):
    merged=next((m for m in sheet.merged_cells.ranges if m.min_row<=row<=m.max_row and m.min_col<=col<=m.max_col),None)
    if merged and (row!=merged.min_row or col!=merged.min_col):continue
    last_col=merged.max_col if merged else col;last_row=merged.max_row if merged else row
    if last_row not in positions:continue
    cell=sheet.cell(row,col);x0=xx[col-1];y1=yy[ri];w=xx[last_col]-x0;h=y1-yy[positions[last_row]+1]
    if cell.fill.patternType=='solid':
     canvas.setFillColor(colors.HexColor(source_color(cell.fill.fgColor,'#ffffff')));canvas.rect(x0,y1-h,w,h,stroke=0,fill=1)
    canvas.setStrokeColor(colors.black);canvas.setLineWidth(.5*scale)
    borders=[(cell.border.left,(x0,y1,x0,y1-h)),(cell.border.top,(x0,y1,x0+w,y1)),(cell.border.right,(x0+w,y1,x0+w,y1-h)),(cell.border.bottom,(x0,y1-h,x0+w,y1-h))]
    for border,coords in borders:
     if border and border.style:canvas.line(*coords)
    text=cell_text(cell)
    if not text:continue
    font='Times-Bold' if cell.font.bold else 'Times-Roman';size=(cell.font.sz or 5)*scale;leading=size*1.15
    # Clip to cell bounds as in the fixed-height source spreadsheet; Excel keeps full text.
    canvas.saveState();path=canvas.beginPath();path.rect(x0+.4,y1-h+.3,w-.8,h-.6);canvas.clipPath(path,stroke=0)
    canvas.setFillColor(colors.HexColor(source_color(cell.font.color)));canvas.setFont(font,size)
    lines=[]
    for line in text.split('\n'):
     if cell.alignment.wrap_text:
      current=''
      for word in line.split():
       if current and stringWidth(current+' '+word,font,size)>w-3:lines.append(current);current=word
       else:current=(current+' '+word).strip()
      lines.append(current)
     else:lines.append(line)
    baseline=y1-h/2+len(lines)*leading/2-size*.85
    for line in lines:
     if cell.alignment.horizontal=='left':canvas.drawString(x0+1.3*scale,baseline,line)
     elif cell.alignment.horizontal=='right':canvas.drawRightString(x0+w-1.3*scale,baseline,line)
     else:canvas.drawCentredString(x0+w/2,baseline,line)
     baseline-=leading
    canvas.restoreState()
  if sheet._images:
   image=sheet._images[0];anchor=image.anchor
   if hasattr(anchor,'_from'):
    origin=anchor._from
    if origin.row+1 in positions:
     x=xx[origin.col]+origin.colOff/12700*scale;y=yy[positions[origin.row+1]]-origin.rowOff/12700*scale
     width=(anchor.ext.cx/12700 if hasattr(anchor,'ext') else image.width*.75)*scale
     height=(anchor.ext.cy/12700 if hasattr(anchor,'ext') else image.height*.75)*scale
     # _data() closes the underlying image stream, so cache bytes for repeated page headers.
     if not hasattr(sheet,'_scale_logo_bytes'):sheet._scale_logo_bytes=image._data()
     canvas.drawImage(ImageReader(BytesIO(sheet._scale_logo_bytes)),x,y-height,width=width,height=height,mask='auto')
  canvas.restoreState()

def scale_pages(sheet):
 height=landscape(letter)[1]-(sheet.page_margins.top+sheet.page_margins.bottom)*72
 scale=PRINT_SCALE;header=sum((sheet.row_dimensions[r].height or sheet.sheet_format.defaultRowHeight)*scale for r in (1,2,3))
 last=int(str(sheet.print_area).split('$')[-1].strip("'")) if sheet.print_area else sheet.max_row
 chunks=[];rows=[];used=header
 for row in range(4,last+1):
  h=(sheet.row_dimensions[row].height or sheet.sheet_format.defaultRowHeight)*scale
  # Keep TOTAL with the preceding unit whenever another page is required.
  total_h=(sheet.row_dimensions[last].height or 18)*scale if row==last-1 else 0
  if rows and used+h+total_h>height:chunks.append(rows);rows=[];used=header
  rows.append(row);used+=h
 if rows:chunks.append(rows)
 return [ScalePage(sheet,chunk) for chunk in chunks]
