"""Opt-in transfer between TWO disposable real-DDL PostgreSQL databases."""
import hashlib
import csv
import json
import os
from io import BytesIO, StringIO
from pathlib import Path
import socket
import subprocess
import sys
import time
import unittest
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from uuid import uuid4
from zipfile import ZipFile, ZIP_DEFLATED
import psycopg
from psycopg import sql
from sqlalchemy.engine import make_url


@unittest.skipUnless(os.getenv('ALFARO_TEST_BACKUP_SOURCE_URL') and os.getenv('ALFARO_TEST_BACKUP_TARGET_URL'),
                     'Requires two empty disposable backup databases')
class BackupTransferTests(unittest.TestCase):
    def test_full_transfer_permissions_integrity_rollback_locks_sessions_and_restart(self):
        root = Path(__file__).resolve().parents[1]
        servers = []
        password = 'BackupTestOnly-' + uuid4().hex
        endpoints = []
        urls = [os.environ['ALFARO_TEST_BACKUP_SOURCE_URL'], os.environ['ALFARO_TEST_BACKUP_TARGET_URL']]
        self.assertNotEqual(urls[0], urls[1])
        for url in urls:
            parsed = make_url(url)
            if not (parsed.database or '').startswith('alfaro_test_'): raise ValueError('Disposable DB required')
            with psycopg.connect(parsed.set(drivername='postgresql').render_as_string(hide_password=False), autocommit=True) as db:
                self.assertEqual(db.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'").fetchone()[0], 0)
                db.execute((root/'V1_DDL.sql').read_text())

        def call(index, path, method='GET', body=None, token='', raw=False, extra_headers=None):
            headers = {'Content-Type':'application/octet-stream' if raw else 'application/json'}
            if token: headers['Authorization']='Bearer '+token
            if extra_headers:headers.update(extra_headers)
            data = body if raw else json.dumps(body).encode() if body is not None else None
            try: response = urlopen(Request(endpoints[index]+path, data=data, headers=headers, method=method), timeout=30)
            except HTTPError as error: response=error
            with response:
                content=response.read()
                return response.status,json.loads(content) if 'json' in response.headers.get('Content-Type','') else content

        def start(index):
            with socket.socket() as probe: probe.bind(('127.0.0.1',0));port=probe.getsockname()[1]
            endpoint=f'http://127.0.0.1:{port}'
            if len(endpoints)<=index:endpoints.append(endpoint)
            else:endpoints[index]=endpoint
            environment=dict(os.environ,DATABASE_URL=urls[index],ALFARO_ADMIN_USER=('QA_SOURCE','QA_TARGET')[index],ALFARO_ADMIN_PASSWORD=password,
                             JWT_SECRET='Disposable-'+str(index),PYTHONDONTWRITEBYTECODE='1')
            process=subprocess.Popen([sys.executable,'-m','uvicorn','app.main:app','--host','127.0.0.1','--port',str(port)],cwd=root,env=environment,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            servers.append(process)
            for _ in range(100):
                try:
                    if call(index,'/health')[0]==200:return process
                except (URLError,OSError):time.sleep(.1)
            raise RuntimeError('Test API failed to start')

        def login(index, username, secret=password):
            status,data=call(index,'/auth/login','POST',{'username':username,'password':secret})
            self.assertEqual(status,200,data);return data['access_token']

        try:
            start(0);target_server=start(1)
            source=login(0,'QA_SOURCE');target=login(1,'QA_TARGET')
            def api(index,path,method='GET',body=None,token=None):
                status,data=call(index,path,method,body,token or (source if index==0 else target))
                self.assertLess(status,300,(status,data));return data
            for index in (0,1):api(index,'/usuarios','POST',dict(username='SHARED_ADMIN',password=password+str(index),role='ADMIN'))
            old_shared=login(1,'SHARED_ADMIN',password+'1')
            api(0,'/catalogos/operaciones','POST',dict(code='BACKUP-OP',buque_viaje='Backup voyage',responsable='QA_SOURCE'))
            for code,kind in [('BACKUP-W','ALMACEN'),('BACKUP-S','BUQUE')]:api(0,'/catalogos/bodegas','POST',dict(code=code,name=code,type=kind))
            api(0,'/catalogos/productos','POST',dict(code='BACKUP-P',name_es='Frijol',piezas_por_palet=40,peso_mt_por_palet=1,largo_m=1.1,ancho_m=1.2,alto_m=1.3))
            api(0,'/usuarios','POST',dict(username='BODEGA2',password=password,role='OPERADOR',simplified=True,operation_code='BACKUP-OP',permissions=['recepcion','carga','bascula']))
            receipt=api(0,'/movimientos/recepcion','POST',dict(folio_operacion='BACKUP-OP',folio_producto='BACKUP-P',bodega_destino_id='BACKUP-W',palets=10,piezas=400,peso_mt=10,responsable='QA_SOURCE'))
            api(0,'/movimientos/carga-buque','POST',dict(folio_operacion='BACKUP-OP',folio_producto='BACKUP-P',bodega_origen_id='BACKUP-W',bodega_destino_id='BACKUP-S',palets=2,piezas=80,peso_mt=2,responsable='QA_SOURCE'))
            api(0,'/configuracion/apariencia','PUT',dict(fondo='#f6f6f6',tinta='#222222'))
            plan={'revision':0,'data':{'geometria':{'ancho_m':12,'largo_m':15},'elementos':[{'id':'backup-pallet','tipo':'PALET','movimiento_id':receipt['id'],'nombre':'Palet QA','ancho_m':1.2,'largo_m':1.1,'fila':0,'columna':0}]}}
            saved_plan=api(0,'/croquis/BACKUP-W','PUT',plan)['data']
            day='2026-10-21'
            ticket=api(0,'/bascula','POST',dict(id=str(uuid4()),revision=0,data=dict(folio_bascula='9001',fecha_entrada=day,hora_entrada='08:00',fecha_salida=day,hora_salida='09:00',placas='QA-9001',conductor='Conductor QA',peso_bruto_kg='30000',peso_tara_kg='10000',peso_neto_kg='20000',operacion='BACKUP-OP',bodega='BACKUP-W')))
            report=api(0,'/bascula/archivos','POST',dict(id=str(uuid4()),desde=day,hasta=day,fecha=day,ticket_id=ticket['id']))
            original_pdf=api(0,'/bascula/archivos/'+report['id']+'/pdf')
            stock=api(0,'/movimientos/stock/disponible?producto=BACKUP-P&bodega=BACKUP-W')
            api(1,'/catalogos/productos','POST',dict(code='TARGET-ONLY',name_es='Preserve on failed restore'))
            status,archive=call(0,'/administracion/respaldos/exportar',token=source);self.assertEqual(status,200)
            self.assertTrue(archive.startswith(b'PK'))
            operator=login(0,'BODEGA2')
            for path,method,body,raw in [('/exportar','GET',None,False),('/validar','POST',archive,True),('/restaurar','POST',{},False)]:
                self.assertEqual(call(0,'/administracion/respaldos'+path,method,body,operator,raw)[0],403)
            self.assertEqual(call(1,'/administracion/respaldos/validar','POST',b'DROP TABLE users;',target,True)[0],422)
            status,inspection=call(1,'/administracion/respaldos/validar','POST',archive,target,True);self.assertEqual(status,200,inspection)
            payload=dict(id=inspection['id'],password=password,confirmation='RESTAURAR')
            self.assertEqual(call(1,'/administracion/respaldos/restaurar','POST',{**payload,'password':password+'1'},old_shared)[0],404)
            corrupt=BytesIO()
            with ZipFile(BytesIO(archive)) as original,ZipFile(corrupt,'w',ZIP_DEFLATED) as output:
                for info in original.infolist():
                    value=original.read(info.filename)
                    if info.filename=='data/0.csv':value+=b'corrupt\n'
                    output.writestr(info.filename,value)
            self.assertEqual(call(1,'/administracion/respaldos/validar','POST',corrupt.getvalue(),target,True)[0],422)
            self.assertEqual(call(1,'/administracion/respaldos/restaurar','POST',{**payload,'password':'wrong'},target)[0],403)
            parsed=make_url(urls[1]);dsn=parsed.set(drivername='postgresql').render_as_string(hide_password=False)
            def sequence_snapshot():
                with psycopg.connect(dsn) as db:
                    names=db.execute("SELECT sequencename FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename").fetchall()
                    return {name:db.execute(sql.SQL('SELECT last_value,is_called FROM {}').format(sql.Identifier('public',name))).fetchone() for (name,) in names}
            sequences_before=sequence_snapshot()
            with psycopg.connect(dsn) as blocker:
                blocker.execute('SELECT pg_advisory_xact_lock_shared(684011988)')
                self.assertEqual(call(1,'/administracion/respaldos/restaurar','POST',payload,target)[0],409)
            # Change a sequence to an impossible value. This passes format inspection,
            # fails AFTER data copying, and must roll back rows, triggers and sequences.
            broken=BytesIO()
            with ZipFile(BytesIO(archive)) as original,ZipFile(broken,'w',ZIP_DEFLATED) as output:
                manifest=json.loads(original.read('manifest.json'));manifest['sequences'][-1]['next']=-1
                for info in original.infolist():output.writestr(info.filename,json.dumps(manifest).encode() if info.filename=='manifest.json' else original.read(info.filename))
            status,bad=call(1,'/administracion/respaldos/validar','POST',broken.getvalue(),target,True);self.assertEqual(status,200,bad)
            self.assertEqual(call(1,'/administracion/respaldos/restaurar','POST',{**payload,'id':bad['id']},target)[0],422)
            # A structurally valid archive with unusable ADMIN hashes must not lock
            # the target out. Checksums alone are not a usable-account check.
            no_admin=BytesIO()
            with ZipFile(BytesIO(archive)) as original,ZipFile(no_admin,'w',ZIP_DEFLATED) as output:
                manifest=json.loads(original.read('manifest.json'))
                record=next(r for r in manifest['tables'] if r['name']=='users')
                rows=list(csv.reader(StringIO(original.read(record['file']).decode())))
                for row in rows:
                    if row[record['columns'].index('role')]=='ADMIN':row[record['columns'].index('password_hash')]='$2b$invalid'
                stream=StringIO();csv.writer(stream,lineterminator='\n').writerows(rows);data=stream.getvalue().encode()
                record.update(size=len(data),sha256=hashlib.sha256(data).hexdigest())
                for info in original.infolist():output.writestr(info.filename,json.dumps(manifest).encode() if info.filename=='manifest.json' else data if info.filename==record['file'] else original.read(info.filename))
            status,bad_admin=call(1,'/administracion/respaldos/validar','POST',no_admin.getvalue(),target,True);self.assertEqual(status,200,bad_admin)
            self.assertEqual(call(1,'/administracion/respaldos/restaurar','POST',{**payload,'id':bad_admin['id']},target)[0],422)
            self.assertEqual(sequence_snapshot(),sequences_before)
            self.assertTrue(any(p['code']=='TARGET-ONLY' for p in api(1,'/catalogos/productos')))
            self.assertEqual(call(1,'/auth/me',token=old_shared)[0],200)
            self.assertEqual(call(1,'/administracion/respaldos/restaurar','POST',payload,target)[0],200)
            self.assertEqual(call(1,'/auth/me',token=old_shared)[0],401)
            target=login(1,'QA_SOURCE');self.assertEqual(call(1,'/auth/login','POST',dict(username='QA_TARGET',password=password))[0],401)
            self.assertEqual(call(1,'/auth/login','POST',dict(username='SHARED_ADMIN',password=password+'1'))[0],401)
            login(1,'SHARED_ADMIN',password+'0')
            epoch=api(1,'/auth/me')['database_epoch'];self.assertNotEqual(epoch,'0')
            self.assertEqual(call(1,'/catalogos/productos/BACKUP-P','PUT',{'name_es':'Frijol'},target)[0],409)
            self.assertEqual(call(1,'/catalogos/productos/BACKUP-P','PUT',{'name_es':'Frijol'},target,extra_headers={'X-Alfaro-Database-Epoch':epoch})[0],200)
            self.assertEqual(api(1,'/movimientos/stock/disponible?producto=BACKUP-P&bodega=BACKUP-W'),stock)
            self.assertEqual(hashlib.sha256(api(1,'/bascula/archivos/'+report['id']+'/pdf')).digest(),hashlib.sha256(original_pdf).digest())
            imported_operator=login(1,'BODEGA2')
            self.assertEqual(call(1,'/auth/me',token=imported_operator)[1]['operation_code'],'BACKUP-OP')
            self.assertEqual(api(1,'/croquis/BACKUP-W')['data'],saved_plan)
            self.assertEqual(api(1,'/configuracion/apariencia'),dict(fondo='#f6f6f6',tinta='#222222'))
            target_server.terminate();target_server.wait(timeout=10);start(1)
            target=login(1,'QA_SOURCE');self.assertEqual(call(1,'/auth/login','POST',dict(username='QA_TARGET',password=password))[0],401)
            self.assertEqual(api(1,'/movimientos/stock/disponible?producto=BACKUP-P&bodega=BACKUP-W'),stock)
            self.assertEqual(call(0,'/auth/me',token=source)[0],200) # Source PC untouched.
            # Imported audit/document sequences must permit subsequent writes.
            api(1,'/bascula/'+ticket['id'],'PUT',dict(id=ticket['id'],revision=ticket['revision'],data={**ticket['data'],'observaciones':'Post restore edit'}))
        finally:
            for server in servers:
                if server.poll() is None:server.terminate();server.wait(timeout=10)
