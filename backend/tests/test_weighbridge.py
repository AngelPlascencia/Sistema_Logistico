import unittest
from datetime import date
from decimal import Decimal
from openpyxl import load_workbook
from pydantic import ValidationError
from app.weighbridge import WeighCapture, allocation, workbook


def capture(**changes):
    data=dict(numero_unidad=1,folio_bascula='TEST',fecha_entrada='2026-10-19',placas='CHECK',
              peso_neto_kg='26538',metodo='IGUAL',lineas=[dict(producto='Frijol',palets=26)])
    data.update(changes)
    return WeighCapture.model_validate(data)


class WeighbridgeTests(unittest.TestCase):
    def test_unit_average_uses_all_products_after_adding_a_pallet(self):
        from app.weighbridge_units import unit_summary
        first=dict(producto='Lenteja',palets=25,referencia_kg_palet='1000')
        second=dict(producto='Harina de maíz',palets=1,referencia_kg_palet='1000')
        linked={'palets':'25','piezas':'1000','peso_mt':'25','recepciones':[]}
        original=capture(peso_neto_kg='26560',lineas=[first])
        self.assertEqual(unit_summary(original,linked)['promedio_bascula_kg'],'1062.400')
        mixed=capture(peso_neto_kg='26560',metodo='PROPORCIONAL',lineas=[first,second])
        summary=unit_summary(mixed,linked)
        self.assertEqual(summary['palets_declarados'],26)
        self.assertEqual(summary['palets_descargados'],'25')
        self.assertEqual(summary['promedio_bascula_kg'],'1021.538')
        result=allocation(mixed)
        self.assertEqual(len(result['palets']),26)
        self.assertEqual(sum(Decimal(p['asignado_kg']) for p in result['palets']),Decimal('26560'))
        self.assertTrue(all(p['promedio_kg_palet']=='1021.538' for p in result['productos']))
        # Partial or voided receipts cannot change the whole-unit scale average.
        for count in ('0','13','26',None):
            self.assertEqual(unit_summary(mixed,dict(linked,palets=count))['promedio_bascula_kg'],'1021.538')
        scale_only=capture(peso_neto_kg='26560',metodo='PENDIENTE',lineas=[])
        self.assertEqual(unit_summary(scale_only,dict(linked,palets='26'))['promedio_bascula_kg'],'1021.538')
        self.assertIsNone(unit_summary(scale_only,dict(linked,palets=None))['promedio_bascula_kg'])

    def test_26_pallets_preserve_26538_kg_exactly(self):
        result=allocation(capture())
        self.assertEqual(len(result['palets']),26)
        self.assertEqual(sum(Decimal(x['asignado_kg']) for x in result['palets']),Decimal('26538'))
        self.assertEqual(result['productos'][0]['promedio_kg_palet'],'1020.692')
        self.assertEqual(sum(x['asignado_kg']=='1020.693' for x in result['palets']),8)

    def test_mixed_references_proportional_and_manual(self):
        lines=[dict(producto='Frijol',palets=10,referencia_kg_palet='1000'),
               dict(producto='Arroz',palets=20,referencia_kg_palet='500')]
        result=allocation(capture(metodo='PROPORCIONAL',lineas=lines))
        self.assertEqual([x['asignado_kg'] for x in result['productos']],['13269.000','13269.000'])
        lines[0]['asignado_kg']='10000.001';lines[1]['asignado_kg']='16537.999'
        manual=allocation(capture(metodo='MANUAL',lineas=lines))
        self.assertEqual(sum(Decimal(x['asignado_kg']) for x in manual['palets']),Decimal('26538'))

    def test_no_invented_mixed_weights(self):
        lines=[dict(producto='Frijol',palets=10),dict(producto='Arroz',palets=16)]
        for method in ('IGUAL','PROPORCIONAL','MANUAL'):
            with self.assertRaises(ValidationError):capture(metodo=method,lineas=lines)
        self.assertEqual(allocation(capture(metodo='PENDIENTE',lineas=lines))['palets'],[])

    def test_weights_dates_precision_and_finite_values(self):
        self.assertEqual(capture(peso_bruto_kg='43068',peso_tara_kg='16530').peso_neto_kg,Decimal('26538'))
        self.assertEqual(capture(peso_bruto_kg='43068',peso_tara_kg='16530',peso_neto_kg=None).peso_neto_kg,Decimal('26538'))
        for changes in (dict(peso_neto_kg='NaN'),dict(peso_neto_kg='1.0001'),dict(peso_neto_kg=0),
                        dict(peso_bruto_kg='1',peso_tara_kg='2'),dict(fecha_salida='2026-10-18')):
            with self.assertRaises(ValidationError):capture(**changes)

    def test_manual_must_balance_and_pending_is_allowed(self):
        with self.assertRaises(ValidationError):
            capture(metodo='MANUAL',lineas=[dict(producto='Frijol',palets=26,asignado_kg='26000')])
        self.assertEqual(allocation(capture(metodo='PENDIENTE',lineas=[]))['estado'],'PENDIENTE')

    def test_excel_keeps_template_headers_logo_and_safe_text(self):
        item=capture(folio_bascula='=1+1',conductor='=HYPERLINK("https://example.invalid")')
        book=load_workbook(workbook([item],date(2026,10,19),'Puerto','Bodega','Alfaro'),data_only=True)
        sheet=book.active
        self.assertEqual(sheet.max_column,21)
        self.assertEqual(sheet['Q3'].value,'PESO\nNETO')
        self.assertEqual(sheet['B4'].data_type,'s');self.assertEqual(sheet['J4'].data_type,'s')
        self.assertEqual(sheet['Q4'].value,26538)
        self.assertEqual(sheet['S4'].value,'-');self.assertIsNone(sheet['S19'].value)
        self.assertEqual(sheet['Q19'].value,26538)
        self.assertEqual(len(sheet._images),1)
        detail=book['DESGLOSE POR PALET']
        self.assertEqual(detail.max_row,27)
        self.assertEqual(sum(Decimal(str(detail.cell(i,5).value)) for i in range(2,28)),Decimal('26538'))
        self.assertFalse(book._external_links)

    def test_partial_pallet_piece_counts_and_dimensions_are_optional_and_validated(self):
        item=capture(lineas=[dict(producto='Frijol',palets=2,piezas_por_palet=40,piezas_detalle=[None,35],largo_m='1.1',ancho_m='1.2',alto_m='1.3')])
        pallets=allocation(item)['palets']
        self.assertEqual([p['piezas'] for p in pallets],[40,35])
        self.assertEqual(pallets[1]['alto_m'],'1.3')
        for changes in (dict(piezas_detalle=[35]),dict(piezas_detalle=[-1,None]),dict(largo_m='NaN')):
            with self.assertRaises(ValidationError):capture(lineas=[dict(producto='Frijol',palets=2,**changes)])

    def test_large_and_empty_export(self):
        book=load_workbook(workbook([capture(numero_unidad=i+1) for i in range(20)],date(2026,10,19)),data_only=True)
        self.assertEqual(book.active['Q24'].value,26538*20)
        self.assertEqual(book['DESGLOSE POR PALET'].max_row,521)
        empty=load_workbook(workbook([],date(2026,10,19)),data_only=True)
        self.assertEqual(empty.active['Q19'].value,0)
        self.assertIsNone(empty.active['G4'].value)
