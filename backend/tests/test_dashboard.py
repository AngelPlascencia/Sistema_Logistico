"""Overview projections: isolated in-memory ledger; no operational database access."""
from datetime import date, time
from decimal import Decimal
import unittest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from app.database import Base, get_db
from app.security import get_current_user
from app.models import (Product, Warehouse, Operation, User, InventoryMovement,
    WeighTicket, WeighTicketCancellation, UserOperationAccess)
from app.routers.dashboard import get_overview, overview


class DashboardTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite://', poolclass=StaticPool, connect_args={'check_same_thread': False})
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.user = User(username='QA', role='ADMIN', active=True)
        self.db.add_all([self.user, Product(code='P1', name_es='Lenteja'), Product(code='P2', name_es='Harina'),
            Warehouse(code='W', name='Almacén', type='ALMACEN'), Warehouse(code='V', name='Buque', type='BUQUE'),
            Operation(code='OP1'), Operation(code='OP2')])
        self.db.flush()
        self.move('old', '2026-10-30', 2, 2, op='OP2')
        self.move('lentils', '2026-11-05', 25, 25)
        self.move('flour', '2026-11-05', 1, 1, product='P2')
        self.move('loaded', '2026-11-06', 3, 3, origin='W', destination='V', kind='CARGA A BUQUE')
        self.move('void', '2026-11-06', 100, 100, state='ANULADO')
        self.move('future', '2026-12-01', 500, 500)
        self.ticket('one')
        self.ticket('pending', complete=False)
        self.ticket('deleted')
        self.db.add(WeighTicketCancellation(ticket_id='deleted', revision=1, motivo='Prueba', changed_by='QA'))
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def move(self, id, day, weight, pallets, product='P1', origin=None, destination='W', kind='RECEPCION BODEGA', state='VALIDO', op='OP1'):
        self.db.add(InventoryMovement(id=id, fecha=date.fromisoformat(day), hora=time(9), folio_producto=product,
            folio_operacion=op, tipo_movimiento=kind, bodega_origen_id=origin, bodega_destino_id=destination,
            peso_mt=Decimal(weight), palets=Decimal(pallets), estado=state, created_by='QA'))

    def ticket(self, id, complete=True):
        data={'folio_bascula': id, 'fecha_entrada': '2026-11-05', 'hora_entrada': '09:00',
            'fecha_salida': '2026-11-05', 'hora_salida': '10:00', 'placas': 'ABC', 'conductor': 'QA',
            'peso_bruto_kg': '43090', 'peso_tara_kg': '16530', 'peso_neto_kg': '26560', 'bodega': 'W', 'operacion': 'OP1'}
        if complete:
            data['peso_remisiones_kg'] = '26059.999'
        if not complete:
            data['hora_salida'] = None
        self.db.add(WeighTicket(id=id, fecha=date(2026, 11, 5), data=data, created_by='QA', updated_by='QA'))

    def summary(self, **filters):
        return overview(self.db, date(2026, 11, 1), date(2026, 11, 30), **filters)

    def test_multiple_products_count_one_unit_and_keep_theoretical_weight(self):
        result = self.summary()
        self.assertEqual(result['recibido_mt'], 26)
        self.assertEqual(result['recibido_palets'], 26)
        self.assertEqual(result['cargado_mt'], 3)
        self.assertEqual(sum(row['peso_mt'] for row in result['packing']), 3)
        self.assertEqual(result['unidades'], 2)
        self.assertEqual(result['pesaje']['comparados'], 1)
        self.assertEqual(result['pesaje']['alertas'], 1)
        self.assertEqual(result['pesaje']['remision_kg'], Decimal('26059.999'))
        self.assertEqual(result['bascula_pendiente'], 1)
        self.assertEqual(sum(w['peso_mt'] for w in result['ubicaciones'] if w['type'] == 'ALMACEN'), 25)
        self.assertEqual(sum(p['peso_mt'] for p in result['productos']), 28)
        self.assertNotIn('void', [m['id'] for m in result['recientes']])

    def test_operation_filters_activity_not_shared_physical_stock(self):
        result = self.summary(operacion='OP2')
        self.assertEqual(result['recibido_mt'], 0)
        self.assertEqual(result['unidades'], 0)
        self.assertEqual(sum(w['peso_mt'] for w in result['ubicaciones']), 28)

    def test_location_filters_stock_and_activity(self):
        result = self.summary(bodega='V')
        self.assertEqual(result['cargado_mt'], 3)
        self.assertEqual(sum(row['peso_mt'] for row in result['packing']), 3)
        self.assertEqual(result['recibido_mt'], 0)
        self.assertEqual(result['unidades'], 0)
        self.assertEqual([w['code'] for w in result['ubicaciones']], ['V'])
        self.assertEqual(result['ubicaciones'][0]['peso_mt'], 3)

    def test_annulment_reactivation_and_adjustments_project_without_writes(self):
        self.db.get(InventoryMovement, 'loaded').estado = 'ANULADO'
        self.move('adjustment', '2026-11-07', '.5', 0, kind='AJUSTE ENTRADA')
        self.db.commit()
        before = self.db.query(InventoryMovement).count()
        result = self.summary()
        self.assertEqual(result['cargado_mt'], 0)
        self.assertEqual(sum(w['peso_mt'] for w in result['ubicaciones']), Decimal('28.5'))
        self.db.get(InventoryMovement, 'loaded').estado = 'VALIDO'
        self.db.commit()
        self.assertEqual(self.summary()['cargado_mt'], 3)
        self.assertEqual(self.db.query(InventoryMovement).count(), before)

    def test_aggregates_are_not_truncated_at_500_tickets(self):
        for i in range(501):
            self.ticket('extra'+str(i))
        self.db.commit()
        self.assertEqual(self.summary()['unidades'], 503)

    def test_endpoint_scope_validation_and_read_only_role(self):
        self.user.role = 'CONSULTA'
        result = get_overview(date(2026, 11, 1), date(2026, 11, 30), db=self.db, user=self.user)
        self.assertEqual(result['recibido_mt'], 26)
        for start, end in [(date(2026, 11, 30), date(2026, 11, 1)), (date(2024, 1, 1), date(2026, 11, 1))]:
            with self.assertRaises(HTTPException) as error:
                get_overview(start, end, db=self.db, user=self.user)
            self.assertEqual(error.exception.status_code, 422)
        self.db.add(UserOperationAccess(username='QA', operation_code='OP1', assigned_by='QA'))
        self.db.commit()
        with self.assertRaises(HTTPException) as error:
            get_overview(date(2026, 11, 1), date(2026, 11, 30), db=self.db, user=self.user)
        self.assertEqual(error.exception.status_code, 403)


if __name__ == '__main__':
    unittest.main()
