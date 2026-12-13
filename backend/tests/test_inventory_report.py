import unittest
from datetime import date
from decimal import Decimal
from zipfile import ZipFile

from openpyxl import load_workbook
from pydantic import ValidationError

from app.inventory_report import inventory_excel, inventory_pdf, inventory_values, _display
from app.schemas import ProductCreate, ProductUpdate


def record(**changes):
    row = dict(name_es='LENTEJA', folio_producto='PRD-001',
               palets=Decimal('25'), piezas=Decimal('1000'), peso_mt=Decimal('25'),
               largo_m=Decimal('1.1'), ancho_m=Decimal('1.2'), alto_m=Decimal('1.1'))
    row.update(changes)
    return row


def section(rows=None, **changes):
    data = dict(code='ALM-02', name='BODEGA 2', rows=[record()] if rows is None else rows)
    data.update(changes)
    return data


class InventoryReportTests(unittest.TestCase):
    def sheet(self, sections=None):
        return load_workbook(inventory_excel(sections or [section()], date(2026, 10, 9))).active

    def test_layout_keeps_reference_columns_merges_and_print_settings(self):
        sheet = self.sheet()
        self.assertEqual(sheet['C1'].value, 'INVENTARIO BODEGA #2')
        self.assertEqual([c.value for c in sheet[4]], [
            'P R O D U C T O', 'TOTAL DE\nPALETS', 'TOTAL\nPIEZAS',
            'PESO NETO\n(MT)', 'LARGO\n(M)', 'ANCHO\n(M)', 'ALTO\n(M)',
            'VOLUMEN\nMÉTRICO (M³)', 'FOLIO'])
        self.assertEqual(sheet.max_column, 9)
        self.assertEqual(sheet.max_row, 77)
        self.assertIn('C1:I1', str(sheet.merged_cells))
        self.assertIn('E73:G73', str(sheet.merged_cells))
        self.assertEqual(sheet.print_title_rows, '$1:$4')
        self.assertEqual(sheet.page_setup.scale, 61)
        self.assertEqual(sheet.row_dimensions[5].height, 12.95)
        self.assertEqual(sheet.column_dimensions['A'].width, 36.42578125)
        self.assertEqual(len(sheet._images), 1)
        self.assertEqual(sheet['A4'].fill.fgColor.rgb, 'FF173B63')
        self.assertEqual(sheet['E5'].fill.fgColor.rgb, 'FFE5F4F7')
        self.assertEqual(sheet['H5'].fill.fgColor.rgb, 'FFFFF4CC')
        self.assertEqual(sheet['A73'].fill.fgColor.rgb, 'FF008995')
        self.assertIsNone(sheet['A76'].value)
        self.assertIsNone(sheet['D76'].value)
        self.assertEqual(sheet.parent.properties.creator, 'Alfaro Marine')
        self.assertIsNone(sheet.parent.properties.lastModifiedBy)

    def test_volume_uses_pallets_not_pieces_and_totals_remain_numeric(self):
        self.assertEqual(inventory_values(record())[7], Decimal('36.300'))
        sheet = self.sheet()
        self.assertEqual(sheet['H5'].value, 36.3)
        self.assertEqual(sheet['H73'].value, 36.3)
        self.assertEqual(sheet['B73'].value, 25)
        self.assertEqual(sheet['C73'].value, 1000)
        self.assertEqual(sheet['D73'].value, 25)
        self.assertEqual(sheet['H5'].data_type, 'n')

    def test_missing_measurements_leave_volume_and_total_pending(self):
        sheet = self.sheet([section([record(), record(folio_producto='PRD-002', alto_m=None)])])
        self.assertIsNone(sheet['G6'].value)
        self.assertIsNone(sheet['H6'].value)
        self.assertIsNone(sheet['H73'].value)
        self.assertIsNotNone(sheet['H6'].comment)
        self.assertEqual(sheet['B73'].value, 50)

    def test_fractional_pallets_are_not_hidden_by_integer_format(self):
        sheet = self.sheet([section([record(palets=Decimal('0.5'))])])
        self.assertEqual(sheet['B5'].value, 0.5)
        self.assertEqual(sheet['B5'].number_format, '#,##0.###')
        self.assertEqual(sheet['B73'].number_format, '#,##0.###')
        self.assertEqual(sheet['H5'].value, 0.726)

    def test_pdf_rounding_matches_excel_and_general_numbers_have_no_extra_zeros(self):
        sheet = self.sheet()
        sheet['D5'] = Decimal('1.125')
        self.assertEqual(_display(sheet['D5']), '1.13')
        sheet['D73'] = Decimal('113.000')
        self.assertEqual(_display(sheet['D73']), '113')

    def test_empty_inventory_retains_form_and_zero_totals(self):
        sheet = self.sheet([section([])])
        self.assertIsNone(sheet['I5'].value)
        self.assertEqual(sheet['B73'].value, 0)
        self.assertEqual(sheet['H73'].value, 0)

    def test_multiple_warehouses_get_independent_sheets_and_logos(self):
        workbook = load_workbook(inventory_excel([
            section(), section([record(palets=Decimal('2'))], code='BUQ-01', name='BODEGA BUQUE 1')]))
        self.assertEqual(workbook.sheetnames, ['ALM-02', 'BUQ-01'])
        self.assertEqual(workbook['BUQ-01']['B73'].value, 2)
        self.assertTrue(all(len(sheet._images) == 1 for sheet in workbook))

    def test_more_than_68_products_extend_table_without_losing_footer(self):
        rows = [record(folio_producto=f'PRD-{i:03}') for i in range(75)]
        sheet = self.sheet([section(rows)])
        self.assertEqual(sheet.max_row, 84)
        self.assertEqual(sheet['I79'].value, 'PRD-074')
        self.assertEqual(sheet['A80'].value, 'TOTAL INVENTARIO')
        self.assertEqual(sheet['B80'].value, 1875)
        self.assertEqual(sheet['H80'].value, 2722.5)
        self.assertIn('E80:G80', str(sheet.merged_cells))
        self.assertIsNone(sheet['A83'].value)
        self.assertIsNone(sheet['D83'].value)
        self.assertEqual(sheet['H79'].fill.fgColor.rgb, 'FFFFF4CC')

    def test_catalog_text_is_not_an_excel_formula_and_external_links_are_absent(self):
        result = inventory_excel([section([record(name_es='=SUM(1,2)', folio_producto='=TEST')])])
        sheet = load_workbook(result).active
        self.assertEqual(sheet['A5'].data_type, 's')
        self.assertEqual(sheet['I5'].data_type, 's')
        result.seek(0)
        with ZipFile(result) as archive:
            self.assertFalse(any('externalLink' in name for name in archive.namelist()))
        self.assertFalse(any(c.data_type == 'f' for row in sheet for c in row))

    def test_pdf_is_generated_for_empty_large_and_multiple_warehouse_reports(self):
        for sections in [[section([])], [section([record()] * 75)], [section(), section(code='ALM-01')]]:
            result = inventory_pdf(sections)
            self.assertTrue(result.getvalue().startswith(b'%PDF-'))
            self.assertGreater(len(result.getvalue()), 10000)

    def test_dimensions_are_optional_positive_finite_and_clearable(self):
        self.assertIsNone(ProductCreate(code='P', name_es='Producto').largo_m)
        self.assertEqual(ProductUpdate(largo_m=None).model_dump(exclude_unset=True), {'largo_m': None})
        for value in ['0', '-1', 'NaN', 'Infinity']:
            with self.assertRaises(ValidationError):
                ProductUpdate(largo_m=value)
        self.assertEqual(ProductUpdate(largo_m='1.10').largo_m, Decimal('1.10'))


if __name__ == '__main__':
    unittest.main()
