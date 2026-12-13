"""Build a read-only review snapshot without installation data or credentials."""

import ast
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile


ROOT = Path(__file__).resolve().parents[1]
GUIDES = ROOT / "docs/revision-ui"
OUTPUT = ROOT / "descargas/ALFARO_REVISION_INTERFAZ.zip"
TEXT_SUFFIXES = {
    ".py", ".ts", ".js", ".mjs", ".cjs", ".json", ".html", ".css", ".md",
    ".txt", ".yml", ".yaml", ".sql", ".bat", ".ps1", ".toml", ".svg",
    ".webmanifest", ".conf", ".template",
}
EXCLUDED = (
    "descargas/", "fixes/", "docs/revision-ui/", ".git/", "node_modules/",
)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT).decode().strip()


def configuration_placeholders():
    """Read only versioned source defaults, never the process env or .env."""
    replacements = {}
    for relative in ("backend/app/security.py", "backend/app/database.py"):
        tree = ast.parse((ROOT / relative).read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Attribute):
                continue
            if node.func.attr != "getenv" or len(node.args) < 2:
                continue
            key, default = node.args[:2]
            if not isinstance(key, ast.Constant) or not isinstance(default, ast.Constant):
                continue
            if not isinstance(key.value, str) or not isinstance(default.value, str):
                continue
            if any(term in key.value for term in ("PASSWORD", "SECRET")) and len(default.value) >= 8:
                replacements[default.value] = "REDACTED_" + key.value
    return replacements


def sanitize(data, path, replacements):
    if path.suffix not in TEXT_SUFFIXES and path.name not in {"Dockerfile", ".gitignore", ".dockerignore"}:
        return data, False
    source = data.decode("utf-8")
    clean = source
    for original, placeholder in sorted(replacements.items(), key=lambda pair: -len(pair[0])):
        clean = clean.replace(original, placeholder)
    # Preserve connection structure while replacing any password in example URLs.
    clean = re.sub(r"(postgres(?:ql)?(?:\+psycopg)?://[^\s:/@\"']+:)[^\s@\"']+(@)",
                   r"\1REDACTED_DB_PASSWORD\2", clean)
    clean = re.sub(r"(?m)^(\s*POSTGRES_PASSWORD:\s*)[^\r\n]+$",
                   r"\1REDACTED_DB_PASSWORD", clean)
    return clean.encode("utf-8"), clean != source


def include(relative):
    path = Path(relative)
    return not (
        relative.startswith(EXCLUDED)
        or path.name.startswith(".env")
        or path.suffix.lower() in {".zip", ".pyc", ".pyo", ".pem", ".key", ".p12", ".dump", ".alfaro"}
        or any(part in {"__pycache__", "node_modules", "dist", ".venv"} for part in path.parts)
    )


def build():
    replacements = configuration_placeholders()
    files = {}
    redacted = []
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")
    for relative in sorted(filter(None, tracked)):
        if not include(relative):
            continue
        original = (ROOT / relative).read_bytes()
        data, changed = sanitize(original, Path(relative), replacements)
        target = "proyecto/" + relative
        files[target] = data
        if changed:
            redacted.append(target)
        if relative.endswith(".py"):
            ast.parse(data.decode("utf-8"), filename=target)

    for source, target in (
        ("PROMPT_REVISION.txt", "01_PROMPT_REVISION.txt"),
        ("CONTEXTO_REVISION.md", "02_CONTEXTO_REVISION.md"),
        ("PLANTILLA_INFORME.md", "03_PLANTILLA_INFORME.md"),
    ):
        files[target] = (GUIDES / source).read_bytes()
    files["00_LEEME.md"] = (
        "# Revisión de Alfaro Marine\n\n"
        "Adjunta este ZIP al chatbot revisor y pega 01_PROMPT_REVISION.txt.\n"
        "Debe entregar únicamente un informe; cópialo después al chat implementador.\n\n"
        "Lee 02_CONTEXTO_REVISION.md. El código está en proyecto/.\n"
        "Abre proyecto/docs/MAPA_PWA.html para el árbol de la interfaz y\n"
        "proyecto/demo/ALFARO_ADMIN_DEMO.html para la demo ADMIN sin API.\n"
        "Extrae el ZIP antes de abrir los HTML. La demo distribuida empieza vacía.\n\n"
        "No hace falta GitHub, Docker ni una base real para revisar.\n"
        "Este paquete no contiene datos de tu instalación. Los datos de las pruebas\n"
        "son sintéticos; DEMO es una confirmación ficticia de la demo.\n"
        "Se sustituyeron credenciales predeterminadas en las copias: este ZIP\n"
        "es para revisión, no para desplegar el sistema.\n"
    ).encode("utf-8")
    manifest = {
        "purpose": "read-only interface review; not an installation distribution",
        "version": (ROOT / "VERSION.txt").read_text().strip(),
        "source_commit": git("rev-parse", "HEAD"),
        "source_branch": git("branch", "--show-current"),
        "redacted_copies": redacted,
        "exclusions": [".env*", ".git", "installed dependencies", "generated dist", "ZIP distributions",
                       "fix distributions", "installation backups, private keys and databases"],
        "files": [{"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
                  for name, data in sorted(files.items())],
    }
    files["MANIFIESTO.json"] = json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8")
    OUTPUT.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(OUTPUT, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in sorted(files.items()):
            entry = zipfile.ZipInfo(name, date_time=(2026, 11, 20, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)
    with zipfile.ZipFile(OUTPUT) as archive:
        assert archive.testzip() is None
        for entry in manifest["files"]:
            assert hashlib.sha256(archive.read(entry["path"])).hexdigest() == entry["sha256"]
        for required in ("proyecto/frontend/index.html", "proyecto/docs/MAPA_PWA.html",
                         "proyecto/docs/MAPA_PWA.pdf", "proyecto/demo/ALFARO_ADMIN_DEMO.html",
                         "proyecto/backend/app/access.py"):
            assert required in archive.namelist(), required
        for name in archive.namelist():
            assert ".." not in Path(name).parts and not name.startswith("/")
            if name.startswith("proyecto/"):
                assert include(name[len("proyecto/"):])
        for original in replacements:
            assert all(original.encode() not in data for data in files.values())
    print(json.dumps({"output": str(OUTPUT.relative_to(ROOT)), "files": len(files),
                      "bytes": OUTPUT.stat().st_size, "redacted_copies": len(redacted),
                      "source_commit": manifest["source_commit"],
                      "validation": "CRC, SHA-256, required inputs, exclusions and Python syntax passed"}, indent=2))


if __name__ == "__main__":
    build()
