import unittest
from datetime import date
from decimal import Decimal
from io import BytesIO
from openpyxl import load_workbook
from pydantic import ValidationError
from app.weighbridge import WeighCapture, allocation, missing_scale_fields, remittance_total, workbook
from app.weighbridge_units import unit_summary


class IndependentReceptionTests(unittest.TestCase):
    def test_merchandise_without_scale_preserves_theoretical_weight_and_dimensions(self):
        capture=WeighCapture(fecha_entrada=date(2026,10,20),metodo='PROPORCIONAL',lineas=[dict(producto='Frijol',palets=2,referencia_kg_palet='1000',remision_kg_detalle=[None,'900'],largo_m='1.1',ancho_m='1.2',alto_m='1.3')])
        self.assertEqual(remittance_total(capture),Decimal('1900'))
        self.assertIn('folio de báscula',missing_scale_fields(capture))
        result=allocation(capture);self.assertEqual(result['estado'],'PENDIENTE')
        self.assertEqual([p['teorico_kg'] for p in result['mercancia']],['1000','900'])
        self.assertEqual(result['mercancia'][1]['alto_m'],'1.3')
        summary=unit_summary(capture,{'palets':None,'piezas':None,'peso_mt':None,'recepciones':[]},True)
        self.assertIsNone(summary['neto_mt']);self.assertIsNone(summary['promedio_bascula_kg'])
        self.assertEqual(summary['remisiones_mt'],'1.9')

    def test_scale_without_merchandise_can_be_complete(self):
        capture=WeighCapture(folio_bascula='20',fecha_entrada='2026-10-20',hora_entrada='08:00',fecha_salida='2026-10-20',hora_salida='09:00',placas='QA',conductor='QA',peso_bruto_kg='2000',peso_tara_kg='500')
        self.assertEqual(missing_scale_fields(capture),[]);self.assertEqual(capture.lineas,[])
        self.assertEqual(load_workbook(workbook([capture],date(2026,10,20))).active['Q4'].value,1500)

    def test_approximate_scale_weight_is_proportional_to_each_pallet_theoretical_weight(self):
        capture=WeighCapture(fecha_entrada='2026-10-20',peso_neto_kg='2000',metodo='PROPORCIONAL',lineas=[dict(producto='Frijol',palets=2,referencia_kg_palet='1000',remision_kg_detalle=[None,'500'])])
        result=allocation(capture)
        self.assertEqual([p['asignado_kg'] for p in result['palets']],['1333.333','666.667'])
        self.assertEqual(remittance_total(capture),Decimal('1500'))
        self.assertEqual(sum(Decimal(p['asignado_kg']) for p in result['palets']),Decimal('2000'))
        self.assertEqual([p['teorico_kg'] for p in result['palets']],['1000','500'])

    def test_incomplete_scale_still_rejects_impossible_weights_and_bad_detail_lengths(self):
        for values in [dict(peso_bruto_kg='10',peso_tara_kg='20'),dict(peso_bruto_kg='20',peso_tara_kg='10',peso_neto_kg='9'),dict(lineas=[dict(producto='QA',palets=2,remision_kg_detalle=['1000'])])]:
            with self.assertRaises(ValidationError):WeighCapture(fecha_entrada='2026-10-20',**values)
