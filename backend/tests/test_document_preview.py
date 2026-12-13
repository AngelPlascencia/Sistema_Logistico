import unittest
from io import BytesIO
from openpyxl import Workbook
from app.document_preview import spreadsheet_preview


class DocumentPreviewTests(unittest.TestCase):
    def test_print_area_repeated_headers_and_paging_preserve_plain_values(self):
        book=Workbook();sheet=book.active;sheet.title='Documento'
        sheet.merge_cells('A1:C1');sheet['A1']='<script>alert(1)</script>'
        sheet.append(['Folio','Piezas','MT']);sheet.print_title_rows='1:2'
        for i in range(160):sheet.append([str(i+1),40,1.025])
        sheet['A400']='Outside print area';sheet.print_area='A1:C162'
        content=BytesIO();book.save(content)
        first=spreadsheet_preview(content.getvalue())
        self.assertEqual(first['total'],160)
        self.assertEqual(first['rows'][0]['cells'][0]['value'],'<script>alert(1)</script>')
        self.assertEqual(first['rows'][0]['cells'][0]['colspan'],3)
        second=spreadsheet_preview(content.getvalue(),offset=150)
        self.assertEqual(len(second['rows']),12)
        self.assertEqual(second['rows'][2]['cells'][0]['value'],'151')
        self.assertEqual(second['rows'][-1]['cells'][0]['value'],'160')
        self.assertEqual(second['rows'][0]['index'],1)
        with self.assertRaises(ValueError):spreadsheet_preview(content.getvalue(),sheet_index=1)
