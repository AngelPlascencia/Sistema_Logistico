"""One-time local account setup. Passwords are entered in the container TTY."""
from getpass import getpass
from http.client import HTTPConnection
from time import monotonic, sleep
from .database import SessionLocal
from .models import User, UserOperationAccess, UserAccessRevision
from .security import hash_password


def configure(db,admin_password,warehouse_password):
    if any(len(p)<6 or len(p.encode('utf-8'))>72 for p in (admin_password,warehouse_password)):
        raise ValueError('Las contraseñas deben tener al menos 6 caracteres y hasta 72 bytes.')
    for username,role,password in [('ADMIN','ADMIN',admin_password),('BODEGA2','OPERADOR',warehouse_password)]:
        user=db.get(User,username)
        if not user:user=User(username=username);db.add(user)
        user.role=role;user.active=True;user.password_hash=hash_password(password)
    db.flush()
    admin_access=db.get(UserOperationAccess,'ADMIN')
    if admin_access:db.delete(admin_access)
    if not db.get(UserOperationAccess,'BODEGA2'):
        db.add(UserOperationAccess(username='BODEGA2',operation_code=None,assigned_by='ADMIN',permissions=['recepcion','carga','bascula']))
        db.add(UserAccessRevision(username='BODEGA2',operation_code=None,simplified=True,permissions=['recepcion','carga','bascula'],changed_by='ADMIN'))
    for user in db.query(User).filter(User.username.notin_(['ADMIN','BODEGA2'])).all():user.active=False
    db.commit()


def main():
    print('Esperando que la API termine de iniciar...')
    deadline=monotonic()+60
    while monotonic()<deadline:
        connection=HTTPConnection('127.0.0.1',8000,timeout=1)
        try:
            connection.request('GET','/health')
            if connection.getresponse().status==200:break
        except OSError:pass
        finally:connection.close()
        sleep(1)
    else:raise RuntimeError('La API no está lista. Revisa docker compose logs api antes de configurar usuarios.')
    admin=getpass('Contraseña para ADMIN: ')
    if admin!=getpass('Confirma contraseña de ADMIN: '):raise ValueError('Las contraseñas de ADMIN no coinciden.')
    warehouse=getpass('Contraseña para BODEGA2: ')
    if warehouse!=getpass('Confirma contraseña de BODEGA2: '):raise ValueError('Las contraseñas de BODEGA2 no coinciden.')
    with SessionLocal() as db:configure(db,admin,warehouse)
    print('ADMIN y BODEGA2 configurados. Otros usuarios quedan inactivos; su historial se conserva.')
    print('ADMIN debe asignar una operación activa a BODEGA2 desde Administración > Usuarios.')


if __name__=='__main__':main()
