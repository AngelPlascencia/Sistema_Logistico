"""Portable data-only archives. No SQL from an uploaded file is executed."""
import hashlib
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from datetime import datetime, timezone
from zipfile import ZipFile, ZIP_DEFLATED
from sqlalchemy import MetaData, text
from psycopg import sql
from .database import engine

FORMAT = 'alfaro-data-backup-v1'
RUNTIME_TABLE = 'system_runtime_state'
MAX_UPLOAD = 256 * 1024 * 1024
MAX_EXPANDED = 1024 * 1024 * 1024
CHUNK = 65536


def schema(connection):
    metadata = MetaData()
    metadata.reflect(connection, schema='public', views=False)
    tables = [t for t in metadata.sorted_tables if t.name != RUNTIME_TABLE]
    columns = {t.name: [c.name for c in t.columns if c.computed is None] for t in tables}
    descriptor = [{'name': t.name, 'columns': [
        {'name': c.name, 'type': str(c.type), 'nullable': c.nullable,
         'generated': str(c.computed.sqltext) if c.computed else None} for c in t.columns],
        'pk': [c.name for c in t.primary_key.columns]} for t in tables]
    signature = hashlib.sha256(json.dumps(descriptor, sort_keys=True).encode()).hexdigest()
    return tables, columns, signature


def copy_statement(table, columns, direction):
    # Names always come from the target schema, never directly from the archive.
    return sql.SQL('COPY {} ({}) {} STDIN WITH (FORMAT CSV, ENCODING \'UTF8\')').format(
        sql.Identifier('public', table), sql.SQL(',').join(map(sql.Identifier, columns)), sql.SQL(direction))


def export_archive():
    file = NamedTemporaryFile(prefix='alfaro-export-', suffix='.alfaro', delete=False)
    path = Path(file.name); file.close()
    try:
        with engine.connect().execution_options(isolation_level='REPEATABLE READ') as conn:
            with conn.begin():
                conn.execute(text('SET TRANSACTION READ ONLY'))
                conn.execute(text("SET LOCAL DateStyle='ISO, YMD'"))
                conn.execute(text("SET LOCAL IntervalStyle='postgres'"))
                conn.execute(text("SET LOCAL TimeZone='UTC'"))
                tables, columns, signature = schema(conn)
                manifest = {'format': FORMAT, 'application': 'Alfaro Marine', 'version': '1.11.0',
                            'created_at': datetime.now(timezone.utc).isoformat(),
                            'schema': signature, 'tables': [], 'sequences': []}
                raw = conn.connection.driver_connection
                with ZipFile(path, 'w', compression=ZIP_DEFLATED) as archive:
                    for index, table in enumerate(tables):
                        name = f'data/{index}.csv'; digest = hashlib.sha256(); size = 0
                        statement = sql.SQL('COPY {} ({}) TO STDOUT WITH (FORMAT CSV, ENCODING \'UTF8\')').format(
                            sql.Identifier('public', table.name), sql.SQL(',').join(map(sql.Identifier, columns[table.name])))
                        with archive.open(name, 'w', force_zip64=True) as output, raw.cursor() as cursor:
                            with cursor.copy(statement) as copy:
                                for chunk in copy:
                                    digest.update(chunk); size += len(chunk); output.write(chunk)
                                    if size > MAX_EXPANDED: raise ValueError('El respaldo supera el límite de 1 GB sin comprimir.')
                        count = conn.execute(text('SELECT count(*) FROM '+conn.dialect.identifier_preparer.quote_schema('public')+'.'+conn.dialect.identifier_preparer.quote(table.name))).scalar_one()
                        manifest['tables'].append({'name': table.name, 'file': name, 'columns': columns[table.name],
                                                   'rows': count, 'size': size, 'sha256': digest.hexdigest()})
                    sequences = conn.execute(text("SELECT sequencename,increment_by FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename")).all()
                    with raw.cursor() as cursor:
                        for name, increment in sequences:
                            cursor.execute(sql.SQL('SELECT last_value,is_called FROM {}').format(sql.Identifier('public', name)))
                            value, called = cursor.fetchone()
                            manifest['sequences'].append({'name': name, 'next': value + increment if called else value})
                    archive.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False))
                if path.stat().st_size > MAX_UPLOAD: raise ValueError('El respaldo supera el límite de 256 MB comprimidos.')
        with ZipFile(path) as result:
            if sum(e.file_size for e in result.infolist()) > MAX_EXPANDED: raise ValueError('El respaldo supera el límite de 1 GB sin comprimir.')
        return path
    except BaseException:
        path.unlink(missing_ok=True)
        raise


def validate_archive(path, connection):
    tables, columns, signature = schema(connection)
    with ZipFile(path) as archive:
        entries = archive.infolist()
        if len(entries) > 200 or len({e.filename for e in entries}) != len(entries):
            raise ValueError('Archivo con entradas duplicadas o demasiados elementos.')
        if sum(e.file_size for e in entries) > MAX_EXPANDED:
            raise ValueError('El respaldo supera el límite de 1 GB sin comprimir.')
        info = archive.getinfo('manifest.json')
        if info.file_size > 1024 * 1024: raise ValueError('Manifiesto demasiado grande.')
        manifest = json.loads(archive.read(info))
        if not isinstance(manifest,dict) or not isinstance(manifest.get('version'),str) or len(manifest['version'])>32 or not isinstance(manifest.get('created_at'),str) or len(manifest['created_at'])>64:
            raise ValueError('Manifiesto inválido.')
        if manifest.get('format') != FORMAT or manifest.get('schema') != signature:
            raise ValueError('El respaldo no corresponde al esquema de esta instalación. Usa la misma versión de la aplicación en ambas PCs.')
        expected = {t.name for t in tables}
        records = manifest.get('tables', [])
        if not isinstance(records, list) or len(records) != len(expected) or {r['name'] for r in records} != expected:
            raise ValueError('El respaldo no contiene todas las tablas esperadas.')
        if {e.filename for e in entries} != {'manifest.json', *(r['file'] for r in records)}:
            raise ValueError('Contenido de respaldo no reconocido.')
        if [r['name'] for r in records] != [t.name for t in tables]:
            raise ValueError('Orden de dependencias incompatible.')
        for index, record in enumerate(records):
            if record['file'] != f'data/{index}.csv' or record['columns'] != columns[record['name']]:
                raise ValueError('Columnas o archivos de respaldo incompatibles.')
            if type(record['rows']) is not int or not 0 <= record['rows'] <= 10000000:
                raise ValueError('Cantidad de registros inválida.')
            info = archive.getinfo(record['file'])
            if info.file_size != record['size']: raise ValueError('Tamaño de respaldo incorrecto.')
            digest = hashlib.sha256()
            with archive.open(info) as data:
                while chunk := data.read(CHUNK): digest.update(chunk)
            if digest.hexdigest() != record['sha256']: raise ValueError('El archivo está incompleto o dañado.')
        current_sequences = {r[0] for r in connection.execute(text("SELECT sequencename FROM pg_sequences WHERE schemaname='public'"))}
        sequences = manifest.get('sequences', [])
        if len(sequences) != len(current_sequences) or {s['name'] for s in sequences} != current_sequences:
            raise ValueError('Secuencias incompatibles.')
        for sequence in sequences:
            if type(sequence['next']) is not int: raise ValueError('Secuencia inválida.')
        return manifest, tables, columns


def restore_archive(path, db, actor):
    from uuid import uuid4
    from .models import SystemRuntimeState
    manifest, tables, columns = validate_archive(path, db.connection())
    db.execute(text("SET LOCAL DateStyle='ISO, YMD'"))
    db.execute(text("SET LOCAL IntervalStyle='postgres'"))
    raw = db.connection().connection.driver_connection
    by_name = {t.name: t for t in tables}
    with raw.cursor() as cursor, ZipFile(path) as archive:
        # One transaction, with all FK/check constraints retained. Only application
        # stock triggers are paused: replaying historical rows must not validate in
        # arbitrary insertion order. No CASCADE; no objects or volumes are dropped.
        cursor.execute("SELECT c.relname,t.tgname,t.tgenabled FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal")
        triggers = cursor.fetchall()
        for table in tables:
            cursor.execute(sql.SQL('ALTER TABLE {} DISABLE TRIGGER USER').format(sql.Identifier('public', table.name)))
        cursor.execute(sql.SQL('TRUNCATE {}').format(sql.SQL(',').join(sql.Identifier('public', t.name) for t in tables)))
        for record in manifest['tables']:
            name = record['name']
            with archive.open(record['file']) as data, cursor.copy(copy_statement(by_name[name].name, columns[name], 'FROM')) as copy:
                while chunk := data.read(CHUNK): copy.write(chunk)
            cursor.execute(sql.SQL('SELECT count(*) FROM {}').format(sql.Identifier('public', name)))
            if cursor.fetchone()[0] != record['rows']: raise ValueError('Cantidad de registros restaurados incorrecta.')
        # At least one usable unrestricted administrator must survive replacement.
        cursor.execute("SELECT count(*) FROM users u WHERE u.active AND u.role='ADMIN' AND u.password_hash ~ '^\\$2[aby]\\$(0[4-9]|1[0-6])\\$[./A-Za-z0-9]{53}$' AND NOT EXISTS (SELECT 1 FROM user_operation_access a WHERE a.username=u.username)")
        if not cursor.fetchone()[0]: raise ValueError('El respaldo debe incluir al menos un ADMIN activo con contraseña configurada.')
        for table, trigger, mode in triggers:
            if table not in by_name: continue
            command = {'O':'ENABLE', 'A':'ENABLE ALWAYS', 'R':'ENABLE REPLICA', 'D':'DISABLE'}[mode]
            cursor.execute(sql.SQL('ALTER TABLE {} {} TRIGGER {}').format(sql.Identifier('public',table),sql.SQL(command),sql.Identifier(trigger)))
        # Unlike setval(), RESTART rolls back with the data if the transaction fails.
        for sequence in manifest['sequences']:
            cursor.execute(sql.SQL('ALTER SEQUENCE {} RESTART WITH {}').format(sql.Identifier('public', sequence['name']), sql.Literal(sequence['next'])))
    runtime = db.get(SystemRuntimeState, 1)
    if not runtime:
        runtime = SystemRuntimeState(id=1); db.add(runtime)
    runtime.auth_epoch = uuid4().hex
    runtime.restored_by = actor
    runtime.restored_at = datetime.now(timezone.utc)
    db.commit()
    return {'restored': True, 'login_required': True}
