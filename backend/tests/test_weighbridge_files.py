import re
import unittest
from datetime import date
from app.weighbridge import WeighCapture, workbook
from app.weighbridge_pdf import printable_workbook


class PrintableWeighbridgeTests(unittest.TestCase):
    def test_printable_inventory_keeps_previous_dates_and_accepts_long_values(self):
        capture=WeighCapture(numero_unidad=1,folio_bascula='QA-PDF',fecha_entrada='2026-10-07',
            placas='QA-123',peso_neto_kg='26560',producto='Frijol <QA> & harina',observaciones=('Nota de prueba '*140)[:2000])
        pdf=printable_workbook(workbook([capture],date(2026,10,17),'ASIPONA','BODEGA QA','ALFARO MARINE').getvalue()).getvalue()
        self.assertTrue(pdf.startswith(b'%PDF-'))
        self.assertGreater(len(pdf),3000)
        self.assertTrue(re.search(rb'/Subtype\s*/Image\b',pdf),'Logo inside a merged header must remain visible')
        self.assertTrue(re.search(rb'/Type\s*/Page\b',pdf))

    def test_empty_and_multi_page_print_layouts(self):
        capture=WeighCapture(numero_unidad=1,folio_bascula='QA-PDF',fecha_entrada='2026-10-07',
            placas='QA-123',peso_neto_kg='26560')
        for count in (0,150):
            pdf=printable_workbook(workbook([capture]*count,date(2026,10,17)).getvalue()).getvalue()
            self.assertTrue(pdf.startswith(b'%PDF-'))
            if count: self.assertGreater(len(re.findall(rb'/Type\s*/Page\b',pdf)),1)
