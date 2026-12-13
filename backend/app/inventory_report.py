"""Inventory layout copied from the supplied BODEGA 2 INV workbook.

The template contains formatting only. All quantities come from the existing
VALIDO ledger; dimensions describe one pallet, and never change stock.
"""
from copy import copy
from datetime import date
from decimal import Decimal, ROUND_HALF_UP, localcontext
from io import BytesIO
from pathlib import Path
import re

from openpyxl import load_workbook
from openpyxl.comments import Comment
from openpyxl.drawing.image import Image
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.cell_range import CellRange
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen.canvas import Canvas

TEMPLATE_DIR = Path(__file__).with_name('report_templates')
DEFAULT_PLACE = 'ASIPONA PAJARITOS, COATZACOALCOS, VERACRUZ, MÉXICO.'
BODY_ROWS = 68


def inventory_values(row):
    dims = [row.get(key) for key in ('largo_m', 'ancho_m', 'alto_m')]
    complete = all(value is not None and value > 0 for value in dims)
    volume = Decimal(row['palets'] or 0)
    if complete:
        for value in dims:
            volume *= Decimal(value)
    else:
        volume = None
    return [row.get('name_es') or row['folio_producto'], row['palets'],
            row['piezas'], row['peso_mt'], *dims, volume, row['folio_producto']]


def inventory_totals(rows):
    """Totals shared by the on-screen table and the existing exports."""
    quantities = [sum((row[column] or Decimal(0) for row in rows), Decimal(0))
                  for column in (1, 2, 3)]
    volumes = [row[7] for row in rows]
    volume = sum(volumes, Decimal(0)) if all(v is not None for v in volumes) else None
    return ['TOTALES', *quantities, None, None, None, volume]


def inventory_title(name):
    name = re.sub(r'\bBODEGA\s+#?(\d+)', r'BODEGA #\1', name.upper())
    return f'INVENTARIO {name}'


def _literal(cell, value):
    # Catalog names and codes are data, including names beginning with '='.
    cell.value = value
    if isinstance(value, str):
        cell.data_type = 's'


def _populate(sheet, section, report_date, place):
    rows = [inventory_values(row) for row in section['rows']]
    size = max(BODY_ROWS, len(rows))
    extra = size - BODY_ROWS
    if extra:
        footer = [(cell.row, cell.column, cell.value, copy(cell._style))
                  for line in sheet.iter_rows(min_row=73, max_row=77, max_col=9)
                  for cell in line if cell.__class__.__name__ != 'MergedCell']
        merges = [str(area) for area in sheet.merged_cells if area.min_row >= 73]
        for area in merges:
            sheet.unmerge_cells(area)
        sheet.delete_rows(73, 5)
        for row, column, value, style in footer:
            cell = sheet.cell(row + extra, column, value)
            cell._style = style
        for area in merges:
            shifted = CellRange(area)
            shifted.shift(row_shift=extra)
            sheet.merge_cells(str(shifted))
        sheet.row_dimensions[73].height = 12.95
    body_styles = [copy(sheet.cell(5, column)._style) for column in range(1, 10)]
    for index in range(size):
        row_number = index + 5
        sheet.row_dimensions[row_number].height = 12.95
        for column in range(1, 10):
            cell = sheet.cell(row_number, column)
            cell._style = copy(body_styles[column - 1])
            _literal(cell, rows[index][column - 1] if index < len(rows) else None)
            if column in (2, 3) and cell.value is not None and cell.value % 1:
                cell.number_format = '#,##0.###'
        if index < len(rows) and rows[index][7] is None:
            sheet.cell(row_number, 8).comment = Comment(
                'Volumen pendiente: completa largo, ancho y alto del palet en Productos.',
                'ALFARO MARINE')
    _literal(sheet['C1'], inventory_title(section['name']))
    sheet['E2'] = report_date
    _literal(sheet['E3'], place)
    total_row = size + 5
    sheet.row_dimensions[total_row].height = 21.95
    totals = inventory_totals(rows)
    for column in (2, 3, 4):
        total = totals[column - 1]
        sheet.cell(total_row, column, total)
        if column in (2, 3) and total % 1:
            sheet.cell(total_row, column).number_format = '#,##0.###'
    sheet.cell(total_row, 8).value = totals[7]
    if totals[7] is None:
        sheet.cell(total_row, 8).comment = Comment(
            'Total pendiente: hay productos sin dimensiones completas.', 'ALFARO MARINE')
    _literal(sheet.cell(total_row, 9), section['code'])
    sheet.print_area = f'A1:I{total_row + 4}'
    sheet.print_title_rows = '1:4'
    sheet.freeze_panes = 'B5'


def inventory_workbook(sections, report_date=None, place=DEFAULT_PLACE):
    workbook = load_workbook(BytesIO((TEMPLATE_DIR / 'inventario.xlsx').read_bytes()), keep_links=False)
    template = workbook.active
    for section in sections:
        sheet = workbook.copy_worksheet(template)
        title = re.sub(r'[\\/*?:\[\]]', '-', section['code'] or 'Inventario')[:31]
        sheet.title = title
        # openpyxl does not copy worksheet images.
        logo = Image(BytesIO((TEMPLATE_DIR / 'logo.png').read_bytes()))
        logo.anchor = copy(template._images[0].anchor)
        sheet.add_image(logo)
        _populate(sheet, section, report_date or date.today(), place)
    workbook.remove(template)
    return workbook


def inventory_excel(sections, report_date=None, place=DEFAULT_PLACE):
    result = BytesIO()
    inventory_workbook(sections, report_date, place).save(result)
    result.seek(0)
    return result


def _display(cell):
    value = cell.value
    if value is None:
        return ''
    if isinstance(value, date):
        return value.strftime('%m-%d-%y')
    if isinstance(value, (int, float, Decimal)):
        value = Decimal(str(value))
        places = {'0.00': 2, '#,##0': 0, '#,##0.###': 3}.get(cell.number_format)
        if places is not None:
            with localcontext() as context:
                context.prec = max(28, len(value.as_tuple().digits), value.adjusted() + places + 2)
                rounded = value.quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)
            rendered = f'{rounded:,.{places}f}' if cell.number_format.startswith('#') else f'{rounded:.{places}f}'
            return rendered.rstrip('0').rstrip('.') if cell.number_format == '#,##0.###' else rendered
        rendered = format(value, 'f')
        return rendered.rstrip('0').rstrip('.') if '.' in rendered else rendered
    return str(value)


def _rgb(color, default):
    return '#' + color.rgb[-6:] if color and color.type == 'rgb' else default


def _draw_sheet(canvas, sheet, rows):
    # Excel's column-width units are converted using its default 7px glyph.
    scale = (sheet.page_setup.scale or 61) / 100
    widths = []
    for column in range(1, 10):
        dimension = sheet.column_dimensions.get(get_column_letter(column))
        width = dimension.width if dimension else sheet.sheet_format.defaultColWidth
        pixels = int(((256 * width + int(128 / 7)) / 256) * 7) + 5
        widths.append(pixels * 0.75 * scale)
    x_positions = [sheet.page_margins.left * 72]
    for width in widths:
        x_positions.append(x_positions[-1] + width)
    top = A4[1] - sheet.page_margins.top * 72
    merges = {area.start_cell.coordinate: area for area in sheet.merged_cells}
    covered = {sheet.cell(row, col).coordinate
               for area in sheet.merged_cells
               for row in range(area.min_row, area.max_row + 1)
               for col in range(area.min_col, area.max_col + 1)
               if (row, col) != (area.min_row, area.min_col)}
    for row in rows:
        height = (sheet.row_dimensions[row].height or sheet.sheet_format.defaultRowHeight) * scale
        bottom = top - height
        for column in range(1, 10):
            cell = sheet.cell(row, column)
            if cell.coordinate in covered:
                continue
            merge = merges.get(cell.coordinate)
            end_col = merge.max_col if merge else column
            left, right = x_positions[column - 1], x_positions[end_col]
            width = right - left
            if cell.fill.patternType == 'solid':
                canvas.setFillColor(HexColor(_rgb(cell.fill.fgColor, '#ffffff')))
                canvas.rect(left, bottom, width, height, stroke=0, fill=1)
            sides = {
                'left': (left, bottom, left, top), 'right': (right, bottom, right, top),
                'top': (left, top, right, top), 'bottom': (left, bottom, right, bottom)}
            for side_name, coordinates in sides.items():
                side = getattr(cell.border, side_name)
                if side and side.style:
                    canvas.setStrokeColor(HexColor(_rgb(side.color, '#000000')))
                    canvas.setLineWidth((1 if side.style == 'medium' else .5) * scale)
                    canvas.line(*coordinates)
            text_value = _display(cell)
            if not text_value:
                continue
            font = 'Helvetica-Bold' if cell.font.b else 'Helvetica'
            font_size = (cell.font.sz or 7) * scale
            lines = text_value.split('\n')
            # Preserve long codes and names within their cells without clipping.
            widest = max(stringWidth(line, font, font_size) for line in lines)
            if widest > width - 4 * scale:
                font_size *= (width - 4 * scale) / widest
            canvas.setFont(font, font_size)
            canvas.setFillColor(HexColor(_rgb(cell.font.color, '#000000')))
            leading = font_size * 1.15
            baseline = bottom + (height + (len(lines) - 1) * leading) / 2 - font_size * .35
            for line in lines:
                if cell.alignment.horizontal == 'center':
                    canvas.drawCentredString((left + right) / 2, baseline, line)
                else:
                    canvas.drawString(left + 2 * scale, baseline, line)
                baseline -= leading
        top = bottom
    anchor = sheet._images[0].anchor
    logo_width = anchor.ext.cx / 12700 * scale
    logo_height = anchor.ext.cy / 12700 * scale
    canvas.drawImage(ImageReader(str(TEMPLATE_DIR / 'logo.png')), x_positions[0],
                     A4[1] - sheet.page_margins.top * 72 - logo_height,
                     width=logo_width, height=logo_height, mask='auto')


def inventory_pdf(sections, report_date=None, place=DEFAULT_PLACE):
    workbook = inventory_workbook(sections, report_date, place)
    result = BytesIO()
    canvas = Canvas(result, pagesize=A4)
    canvas.setTitle('Inventario por bodega — ALFARO MARINE')
    canvas.setAuthor('ALFARO MARINE')
    for sheet in workbook:
        total_row = sheet.max_row - 4
        body = list(range(5, total_row))
        for offset in range(0, len(body), BODY_ROWS):
            page_rows = list(range(1, 5)) + body[offset:offset + BODY_ROWS]
            if offset + BODY_ROWS >= len(body):
                page_rows += list(range(total_row, total_row + 5))
            _draw_sheet(canvas, sheet, page_rows)
            canvas.showPage()
    canvas.save()
    result.seek(0)
    return result
