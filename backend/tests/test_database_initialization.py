"""Opt-in PostgreSQL initialization lifecycle; requires an EMPTY alfaro_test_* DB."""
import os
from pathlib import Path
import subprocess
import sys
import unittest
from uuid import uuid4

import psycopg
from sqlalchemy.engine import make_url


@unittest.skipUnless(os.getenv('ALFARO_TEST_INIT_DATABASE_URL'),
                     'Requires a disposable initialization database')
class DatabaseInitializationTests(unittest.TestCase):
    def test_empty_init_optional_demo_and_existing_data_survive_bootstrap(self):
        url = os.environ['ALFARO_TEST_INIT_DATABASE_URL']
        parsed = make_url(url)
        if not (parsed.database or '').startswith('alfaro_test_'):
            raise ValueError('Initialization test requires an alfaro_test_* database')
        root = Path(__file__).resolve().parents[1]
        environment = dict(os.environ, DATABASE_URL=url,
                           ALFARO_ADMIN_USER='QA_INIT_ADMIN',
                           ALFARO_ADMIN_PASSWORD=uuid4().hex,
                           PYTHONDONTWRITEBYTECODE='1')

        def bootstrap():
            subprocess.run([sys.executable, '-c', 'import app.main'], cwd=root,
                           env=environment, check=True, timeout=60,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        with psycopg.connect(parsed.set(drivername='postgresql').render_as_string(
                hide_password=False), autocommit=True) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM information_schema.tables "
                                        "WHERE table_schema='public'").fetchone()[0], 0,
                             'Initialization database must be empty')
            db.execute((root / 'V1_DDL.sql').read_text())
            bootstrap()
            for table in ('products', 'warehouses', 'operations', 'inventory_movements'):
                self.assertEqual(db.execute(f'SELECT count(*) FROM {table}').fetchone()[0], 0)
            self.assertEqual(db.execute('SELECT count(*) FROM inventory_movement_types').fetchone()[0], 7)
            users = db.execute('SELECT username,password_hash,role,active FROM users ORDER BY username').fetchall()
            self.assertEqual([row[0] for row in users], ['QA_INIT_ADMIN', 'SISTEMA'])
            bootstrap()
            self.assertEqual(db.execute('SELECT username,password_hash,role,active FROM users ORDER BY username').fetchall(), users)
            self.assertEqual(db.execute('SELECT count(*) FROM products').fetchone()[0], 0)

            demo = (root / 'seeds/demo.sql').read_text()
            db.execute(demo)
            self.assertEqual(db.execute('SELECT count(*) FROM products').fetchone()[0], 1)
            self.assertEqual(db.execute('SELECT count(*) FROM warehouses').fetchone()[0], 9)
            self.assertEqual(db.execute('SELECT count(*) FROM operations').fetchone()[0], 2)
            db.execute("UPDATE products SET name_es='Existing edited product' WHERE code='PRD-001'")
            db.execute("INSERT INTO warehouses (code,name,type) VALUES ('CUSTOM','Existing warehouse','ALMACEN')")
            db.execute("INSERT INTO users (username,password_hash,role,active) VALUES ('USUARIO_INACTIVO_QA','PENDIENTE_CONFIGURAR','OPERADOR',false)")
            environment['ALFARO_ADMIN_PASSWORD'] = uuid4().hex
            before = {table: db.execute(f'SELECT * FROM {table} ORDER BY 1').fetchall()
                      for table in ('products', 'warehouses', 'operations', 'users')}
            db.execute(demo)
            bootstrap()
            for table, rows in before.items():
                self.assertEqual(db.execute(f'SELECT * FROM {table} ORDER BY 1').fetchall(), rows)
            self.assertEqual(db.execute('SELECT count(*) FROM inventory_movements').fetchone()[0], 0)
