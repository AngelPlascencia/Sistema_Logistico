
from io import BytesIO
from datetime import date, datetime
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from sqlalchemy import text, or_
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer, Image as PDFImage
from xml.sax.saxutils import escape
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.drawing.image import Image as ExcelImage
from openpyxl.utils import get_column_letter
from ..database import get_db
from ..weighbridge_pdf import printable_workbook
from ..document_preview import spreadsheet_preview
from ..models import WeighTicket, WeighTicketCancellation, WeighTicketReceipt, InventoryMovement
from ..weighbridge_units import project_units
from ..weighbridge import add_unit_sheet
from ..security import get_current_user
from ..inventory_report import (DEFAULT_PLACE, TEMPLATE_DIR, inventory_excel, inventory_pdf,
                                inventory_values, inventory_totals, inventory_title)

router = APIRouter(prefix="/reportes", tags=["Reportes"])

def _safe(v):
    return "" if v is None else str(v)

def _pdf_response(title, headers, rows, filename, totals=None):
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), rightMargin=24, leftMargin=24, topMargin=24, bottomMargin=24)
    styles = getSampleStyleSheet()
    elems = [PDFImage(str(TEMPLATE_DIR / "logo.png"), width=210, height=48),
             Spacer(1, 10), Paragraph(escape(title), styles["Heading2"]),
             Paragraph(datetime.now().strftime("Generado: %Y-%m-%d %H:%M"), styles["Normal"]),
             Spacer(1, 10)]
    data = [headers] + [[_safe(c) for c in r] for r in rows]
    if totals:
        data.append(totals)
    cell_style = ParagraphStyle("ReportCell", fontName="Helvetica", fontSize=7, leading=9,
                                textColor=colors.HexColor("#17324D"), wordWrap="CJK")
    header_style = ParagraphStyle("ReportHeader", parent=cell_style, fontName="Helvetica-Bold",
                                  textColor=colors.white)
    total_style = ParagraphStyle("ReportTotal", parent=header_style)
    weights = [min(max(max(len(_safe(row[i])) for row in data), 8), 30)
               for i in range(len(headers))]
    widths = [doc.width * weight / sum(weights) for weight in weights]
    table_data = [[Paragraph(escape(_safe(value)), header_style if r == 0 else
                            total_style if totals and r == len(data)-1 else cell_style)
                   for value in row] for r, row in enumerate(data)]
    table = Table(table_data, colWidths=widths, repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND",(0,0),(-1,0),colors.HexColor("#173B63")),
        ("TEXTCOLOR",(0,0),(-1,0),colors.white),
        ("FONTNAME",(0,0),(-1,0),"Helvetica-Bold"),
        ("FONTSIZE",(0,0),(-1,-1),8),
        ("GRID",(0,0),(-1,-1),0.35,colors.HexColor("#B8D2E3")),
        ("VALIGN",(0,0),(-1,-1),"MIDDLE"),
        ("ROWBACKGROUNDS",(0,1),(-1,-2),[colors.white, colors.HexColor("#F7FAFC")]),
    ]))
    if totals:
        table.setStyle(TableStyle([("FONTNAME",(0,-1),(-1,-1),"Helvetica-Bold"),
                                   ("BACKGROUND",(0,-1),(-1,-1),colors.HexColor("#008995")),
                                   ("TEXTCOLOR",(0,-1),(-1,-1),colors.white)]))
    elems.append(table)
    doc.build(elems)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="{filename}"'})

def _xlsx_response(title, headers, rows, filename, totals=None):
    wb = Workbook()
    ws = wb.active
    ws.title = "Reporte"
    last_column = get_column_letter(len(headers))
    logo = ExcelImage(BytesIO((TEMPLATE_DIR / "logo.png").read_bytes()))
    logo.width, logo.height = 200, 45
    ws.add_image(logo, "A1")
    ws.merge_cells(f"C1:{last_column}1")
    ws["C1"] = title
    ws["C1"].data_type = "s"
    ws["C1"].font = Font(name="Arial", bold=True, size=12, color="FFFFFF")
    for line in ws.iter_rows(min_row=1, max_row=1, min_col=3, max_col=len(headers)):
        for cell in line:
            cell.fill = PatternFill("solid", fgColor="173B63")
    ws["C1"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 28
    ws.row_dimensions[2].height = 20
    ws["C2"] = "F E C H A"
    ws["E2"] = datetime.now()
    ws["E2"].number_format = "yyyy-mm-dd hh:mm"
    for column, value in enumerate(headers, 1):
        ws.cell(4, column, value)
    header_row = 4
    for cell in ws[header_row]:
        cell.font = Font(name="Arial", bold=True, size=8, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="173B63")
        cell.alignment = Alignment(horizontal="center")
    for r in rows:
        ws.append(r)
        for cell in ws[ws.max_row]:
            if isinstance(cell.value, str):
                cell.data_type = "s"
            cell.font = Font(name="Arial", size=8, color="17324D")
    if totals:
        ws.append(totals)
        for c in ws[ws.max_row]:
            c.font = Font(name="Arial", bold=True, size=8, color="FFFFFF")
            c.fill = PatternFill("solid", fgColor="008995")
    for col in ws.columns:
        letter = get_column_letter(col[0].column)
        width = min(max(max((len(str(c.value or "")) for c in col), default=8) + 2, 10), 42)
        ws.column_dimensions[letter].width = width
    ws.freeze_panes = "A5"
    ws.print_title_rows = "1:4"
    ws.print_area = f"A1:{last_column}{ws.max_row}"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    out = BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'})

def _inventory_rows(db: Session, operacion: str | None, bodega: str | None = None, desde=None,hasta=None,modo='existencias'):
    where = "AND m.folio_operacion=:op" if operacion else ""
    if desde and hasta and desde>hasta:raise HTTPException(422,'Revisa el periodo.')
    date_where=(' AND m.fecha<=:hasta' if hasta else '')+(' AND m.fecha>=:desde' if desde and modo=='entradas' else '')
    source_where=" AND 1=0" if modo=='entradas' else ''
    bodega_where = "WHERE l.bodega_id=:bodega" if bodega else ""
    sql = text(f"""
    WITH ledger AS (
      SELECT m.folio_operacion, m.bodega_destino_id bodega_id, m.folio_producto,
             m.palets palets, m.piezas piezas, m.peso_mt peso_mt
      FROM inventory_movements m
      WHERE m.estado='VALIDO' AND m.bodega_destino_id IS NOT NULL {where} {date_where}
      UNION ALL
      SELECT m.folio_operacion, m.bodega_origen_id bodega_id, m.folio_producto,
             -m.palets, -m.piezas, -m.peso_mt
      FROM inventory_movements m
      WHERE m.estado='VALIDO' AND m.bodega_origen_id IS NOT NULL {where} {date_where} {source_where}
    )
    SELECT l.bodega_id, l.folio_producto, p.name_es,
           p.largo_m, p.ancho_m, p.alto_m, w.name bodega_name,
           SUM(l.palets) palets, SUM(l.piezas) piezas, SUM(l.peso_mt) peso_mt
    FROM ledger l
    JOIN products p ON p.code=l.folio_producto
    JOIN warehouses w ON w.code=l.bodega_id
    {bodega_where}
    GROUP BY l.bodega_id,l.folio_producto,p.name_es,p.largo_m,p.ancho_m,p.alto_m,w.name
    HAVING ABS(SUM(l.palets))>0.000001 OR ABS(SUM(l.piezas))>0.000001 OR ABS(SUM(l.peso_mt))>0.000001
    ORDER BY l.bodega_id,l.folio_producto
    """)
    return db.execute(sql, {"op": operacion, "bodega": bodega,"desde":desde,"hasta":hasta}).mappings().all()

def _movement_rows(db: Session, folio_operacion: str | None, tipo: str | None):
    clauses = ["1=1"]
    params = {}
    if folio_operacion:
        clauses.append("folio_operacion=:op"); params["op"]=folio_operacion
    if tipo:
        clauses.append("tipo_movimiento=:tipo"); params["tipo"]=tipo
    sql = text(f"""
      SELECT id, fecha, hora, folio_operacion, tipo_movimiento, folio_producto,
             bodega_origen_id, bodega_destino_id, palets, piezas, peso_mt,
             responsable, estado, observaciones
      FROM inventory_movements
      WHERE {' AND '.join(clauses)}
      ORDER BY fecha DESC, hora DESC
    """)
    return db.execute(sql, params).mappings().all()

def _inventory_sections(db, operacion, bodega,desde=None,hasta=None,modo='existencias'):
    if operacion and not db.execute(text("SELECT code FROM operations WHERE code=:code"), {"code": operacion}).first():
        raise HTTPException(404, "Operación no existe")
    selected = None
    if bodega:
        selected = db.execute(text("SELECT code,name FROM warehouses WHERE code=:code"), {"code": bodega}).mappings().first()
        if not selected:
            raise HTTPException(404, "Bodega no existe")
    sections = {}
    for row in _inventory_rows(db, operacion, bodega,desde,hasta,modo):
        section = sections.setdefault(row["bodega_id"], {
            "code": row["bodega_id"], "name": row["bodega_name"] or row["bodega_id"], "rows": []})
        section["rows"].append(row)
    if not sections:
        return [{"code": bodega or "Inventario", "name": (selected["name"] or bodega) if selected else "GENERAL", "rows": []}]
    return list(sections.values())


@router.get("/inventario")
def inventario(operacion: str | None = None, bodega: str | None = None,
               fecha: date | None = None,desde:date|None=None,hasta:date|None=None,modo:str=Query('existencias',pattern='^(existencias|entradas)$'),
               lugar: str = Query(DEFAULT_PLACE, max_length=180),
               db: Session = Depends(get_db)):
    """Read-only inventory: the same nine columns and totals as Excel/PDF."""
    def values(items):
        # Preserve Decimal precision on the wire, including missing dimensions.
        return [str(value) if isinstance(value, Decimal) else value for value in items]

    sections = []
    for section in _inventory_sections(db, operacion, bodega,desde,hasta,modo):
        rows = [inventory_values(row) for row in section['rows']]
        sections.append({"code": section['code'], "title": inventory_title(section['name']),
                         "rows": [values(row) for row in rows],
                         "totals": values([*inventory_totals(rows), section['code']])})
    return {"fecha": fecha or hasta or date.today(), "lugar": lugar, "sections": sections}


def _period_units(db,bodega,operacion,desde,hasta,modo):
    if not desde and not hasta:return []
    q=db.query(WeighTicket).filter(~db.query(WeighTicketCancellation).filter(WeighTicketCancellation.ticket_id==WeighTicket.id).exists())
    linked=db.query(WeighTicketReceipt).join(InventoryMovement,InventoryMovement.id==WeighTicketReceipt.movement_id).filter(WeighTicketReceipt.ticket_id==WeighTicket.id,InventoryMovement.estado=='VALIDO')
    if bodega:linked=linked.filter(InventoryMovement.bodega_destino_id==bodega)
    if operacion:linked=linked.filter(InventoryMovement.folio_operacion==operacion)
    if modo=='entradas':
        if desde:linked=linked.filter(InventoryMovement.fecha>=desde)
        if hasta:linked=linked.filter(InventoryMovement.fecha<=hasta)
        q=q.filter(linked.exists())
    else:
        if desde:q=q.filter(WeighTicket.fecha>=desde)
        if hasta:q=q.filter(WeighTicket.fecha<=hasta)
        if bodega:q=q.filter(or_(WeighTicket.data['bodega'].as_string()==bodega,linked.exists()))
        if operacion:q=q.filter(or_(WeighTicket.data['operacion'].as_string()==operacion,linked.exists()))
    rows=q.limit(501).all()
    if len(rows)>500:raise HTTPException(422,'Acota el periodo: máximo 500 unidades.')
    _,summaries=project_units(db,rows)
    for summary in summaries:
        active=[r for r in summary['recepciones'] if r['estado']=='VALIDO' and (not bodega or r['bodega']==bodega)
            and (not operacion or r['operacion']==operacion) and (not hasta or r['fecha']<=str(hasta))
            and (modo!='entradas' or not desde or r['fecha']>=str(desde))]
        summary['recepciones']=active;summary['fechas_descarga']=', '.join(sorted({r['fecha'] for r in active}))
        for target,source in [('palets_descargados','palets'),('piezas_descargadas','piezas'),('descargado_mt','peso_mt')]:
            summary[target]=str(sum((Decimal(r[source]) for r in active),Decimal(0))) if active else None
    return summaries


def _inventory_file(db,operacion,bodega,fecha,lugar,desde,hasta,modo):
    fecha=fecha or hasta or date.today()
    result=inventory_excel(_inventory_sections(db,operacion,bodega,desde,hasta,modo),fecha,lugar)
    if not desde and not hasta:return result
    book=load_workbook(result);add_unit_sheet(book,_period_units(db,bodega,operacion,desde,hasta,modo))
    output=BytesIO();book.save(output);output.seek(0);return output


@router.get('/inventario/vista')
def inventory_preview(operacion:str|None=None,bodega:str|None=None,fecha:date|None=None,
    lugar:str=Query(DEFAULT_PLACE,max_length=180),desde:date|None=None,hasta:date|None=None,
    modo:str=Query('existencias',pattern='^(existencias|entradas)$'),hoja:int=Query(0,ge=0),offset:int=Query(0,ge=0),
    db:Session=Depends(get_db),user=Depends(get_current_user)):
    try:return spreadsheet_preview(_inventory_file(db,operacion,bodega,fecha,lugar,desde,hasta,modo).getvalue(),hoja,offset)
    except ValueError as exc:raise HTTPException(422,str(exc))


@router.get("/inventario/pdf")
def inventario_pdf(operacion: str | None = None, bodega: str | None = None,
                   fecha: date | None = None,desde:date|None=None,hasta:date|None=None,modo:str=Query('existencias',pattern='^(existencias|entradas)$'),
                   lugar: str = Query(DEFAULT_PLACE, max_length=180),
                   db: Session = Depends(get_db)):
    return StreamingResponse(
        printable_workbook(_inventory_file(db,operacion,bodega,fecha,lugar,desde,hasta,modo).getvalue()) if desde or hasta else inventory_pdf(_inventory_sections(db, operacion, bodega), fecha, lugar),
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="inventario.pdf"'})


@router.get("/inventario/excel")
def inventario_excel(operacion: str | None = None, bodega: str | None = None,
                     fecha: date | None = None,desde:date|None=None,hasta:date|None=None,modo:str=Query('existencias',pattern='^(existencias|entradas)$'),
                     lugar: str = Query(DEFAULT_PLACE, max_length=180),
                     db: Session = Depends(get_db)):
    return StreamingResponse(
        _inventory_file(db,operacion,bodega,fecha,lugar,desde,hasta,modo),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="inventario.xlsx"'})

@router.get("/movimientos/pdf")
def movimientos_pdf(folio_operacion: str | None=None, tipo: str | None=None, db: Session=Depends(get_db)):
    rows = _movement_rows(db, folio_operacion, tipo)
    data = [[r["id"],r["fecha"],r["folio_operacion"],r["tipo_movimiento"],r["folio_producto"],
             r["bodega_origen_id"],r["bodega_destino_id"],r["palets"],r["piezas"],r["peso_mt"],r["estado"]] for r in rows]
    return _pdf_response("Movimientos",
        ["ID","Fecha","Operación","Tipo","Producto","Origen","Destino","Palets","Piezas","MT","Estado"],
        data, "movimientos.pdf")

@router.get("/movimientos/excel")
def movimientos_excel(folio_operacion: str | None=None, tipo: str | None=None, db: Session=Depends(get_db)):
    rows = _movement_rows(db, folio_operacion, tipo)
    data = [[r["id"],r["fecha"],r["hora"],r["folio_operacion"],r["tipo_movimiento"],r["folio_producto"],
             r["bodega_origen_id"],r["bodega_destino_id"],r["palets"],r["piezas"],r["peso_mt"],
             r["responsable"],r["estado"],r["observaciones"]] for r in rows]
    return _xlsx_response("Movimientos",
        ["ID","Fecha","Hora","Operación","Tipo","Producto","Origen","Destino","Palets","Piezas","MT","Responsable","Estado","Observaciones"],
        data, "movimientos.xlsx")

@router.get("/carga-buque/pdf")
def carga_buque_pdf(folio_operacion: str, db: Session=Depends(get_db)):
    op = db.execute(text("SELECT code,buque_viaje,terminal_muelle FROM operations WHERE code=:op"),{"op":folio_operacion}).mappings().first()
    if not op:
        raise HTTPException(404, "Operación no existe")
    rows = db.execute(text("""
      SELECT folio_producto,bodega_destino_id,
             SUM(palets) palets,SUM(piezas) piezas,SUM(peso_mt) peso_mt
      FROM inventory_movements
      WHERE estado='VALIDO' AND tipo_movimiento='CARGA A BUQUE' AND folio_operacion=:op
      GROUP BY folio_producto,bodega_destino_id
      ORDER BY folio_producto,bodega_destino_id
    """),{"op":folio_operacion}).mappings().all()
    data=[[r["folio_producto"],r["bodega_destino_id"],r["palets"],r["piezas"],r["peso_mt"]] for r in rows]
    tp=sum((r["palets"] or 0) for r in rows); tz=sum((r["piezas"] or 0) for r in rows); tm=sum((r["peso_mt"] or 0) for r in rows)
    title=f"Manifiesto de carga - {folio_operacion} - {op['buque_viaje'] or ''}"
    return _pdf_response(title,["Producto","Bodega buque","Palets","Piezas","Peso MT"],data,
        f"manifiesto_{folio_operacion}.pdf",["","TOTALES",tp,tz,tm])
