"""Genera las descargas de la versión confirmada en Git."""
from pathlib import Path
from subprocess import check_output
from zipfile import ZipFile
from io import BytesIO
import re
import sys

root = Path(__file__).resolve().parents[1]


def git(*args):
    return check_output(['git', *args], cwd=root)


def main():
    commit = git('rev-parse', 'HEAD').decode().strip()
    version = git('show', commit + ':VERSION.txt').decode().strip()
    if not re.fullmatch(r'[0-9]+(?:\.[0-9]+){2}(?:[-+][\w.-]+)?', version):
        raise SystemExit('Revisa VERSION.txt')
    prefix = 'Alfaro_Marine/'
    archive = git('archive', '--format=zip', '--prefix=' + prefix, commit)
    demo = 'ALFARO_ADMIN_DEMO'
    standalone = git('show', commit + ':demo/' + demo + '.zip')
    with ZipFile(BytesIO(archive)) as package, ZipFile(BytesIO(standalone)) as small:
        for z in (package, small):
            if z.testzip():
                raise SystemExit('ZIP dañado')
        for name in package.namelist():
            path = name.removeprefix(prefix)
            if (path.startswith('descargas/') and path.lower().endswith('.zip')) or path == 'demo/' + demo + '.zip':
                raise SystemExit('Paquete duplicado en ' + path)
        for path in ('frontend/index.html', 'backend/app/main.py', 'docker-compose.yml', 'ABRIR_SISTEMA_ALFARO.bat'):
            package.getinfo(prefix + path)
        html = package.read(prefix + 'demo/' + demo + '.html')
        if html != small.read(demo + '.html'):
            raise SystemExit('Regenera la demo HTML y ZIP antes de publicar')
    out = Path(sys.argv[1]) / version
    out.mkdir(parents=True, exist_ok=True)
    for filename, data in [(f'Alfaro_{version}_ligero.zip', archive),
                           (demo + '.html', html), (demo + '.zip', standalone)]:
        target = out / filename
        target.write_bytes(data)
        print(target, len(data), 'bytes')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Uso: python scripts/descargas.py DIRECTORIO_DESTINO')
    main()
