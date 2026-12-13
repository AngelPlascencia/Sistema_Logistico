"""Overwrite preview only: no database connection or stock writes."""
from datetime import date
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4
from sqlalchemy import exists
from app.models import WeighTicketCancellation
from app.weighbridge import WeighCapture
from app.weighbridge_import import inspect_scale_plan

class Query:
 def __init__(self,rows):self.rows=rows
 def filter(self,*args):return self
 def exists(self):return exists().where(WeighTicketCancellation.ticket_id=='dummy')
 def all(self):return self.rows

class ScaleOverwriteTests(TestCase):
 def preview(self,policy,role='ADMIN',entry='2026-11-08',linked=False):
  saved=WeighCapture(folio_bascula='123',fecha_entrada=date(2026,11,8),fecha_salida=date(2026,11,8),hora_entrada='08:00:00',hora_salida='10:00:00',placas='ANTERIOR',conductor='CHOFER',peso_bruto_kg='3000',peso_tara_kg='1000',peso_neto_kg='2000',bodega='ALM-01',operacion='OP-01',recepciones_ids=[str(uuid4())] if linked else []).model_dump(mode='json')
  ticket=SimpleNamespace(id=str(uuid4()),revision=3,fecha=date(2026,11,8),data=saved,created_by='ADMIN')
  db=SimpleNamespace(query=lambda *args:Query([ticket]));raw={k:saved.get(k,'') for k in ['folio_bascula','fecha_entrada','fecha_salida','hora_entrada','hora_salida','placas','conductor','peso_bruto_kg','peso_tara_kg','peso_neto_kg']};raw.update(placas='NUEVA',fecha_entrada=entry)
  plan={'seed':uuid4().hex,'context':{'lugar':'L','ubicacion':'U','empresa':'E'},'rows':[{'row':4,'raw':raw,'source_errors':[],'explicit_hours':[]}]}
  with patch('app.weighbridge_import.profile',return_value=None):return inspect_scale_plan(plan,db,SimpleNamespace(username='ADMIN',role=role),policy=policy),saved
 def test_keep_does_not_change_existing_values(self):
  result,_=self.preview('skip');self.assertEqual(result['rows'][0]['data']['placas'],'ANTERIOR');self.assertEqual(result['counts']['existing'],1)
 def test_replace_preserves_ticket_merchandise_context_and_identity(self):
  result,saved=self.preview('replace');row=result['rows'][0];self.assertEqual(row['data']['placas'],'NUEVA');self.assertEqual(row['revision'],3);self.assertEqual(result['counts']['fill'],1)
  for key in ['lineas','recepciones_ids','bodega','operacion','metodo']:self.assertEqual(row['data'][key],saved[key])
 def test_linked_reception_date_is_locked(self):
  result,_=self.preview('replace',entry='2026-11-07',linked=True);self.assertEqual(result['counts']['invalid'],1);self.assertTrue(any('fecha' in e for e in result['rows'][0]['errors']))
 def test_operator_cannot_use_admin_overwrite(self):
  with self.assertRaisesRegex(ValueError,'ADMIN'):self.preview('replace',role='OPERADOR')
