from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware
from .database import Base, engine, wait_for_database
from .routers import movimientos, catalogos, reportes, auth, usuarios, bascula, croquis, apariencia, respaldos, importaciones, bascula_import, documentos, dashboard
from .db_patches import apply_runtime_patches
from .security import ensure_bootstrap_admin
from .access import restrict_routes

# Inicialización idempotente para el entorno de desarrollo
wait_for_database()
Base.metadata.create_all(bind=engine)
apply_runtime_patches()
ensure_bootstrap_admin()

app = FastAPI(
    title="ALFARO MARINE - API",
    description="Recepción, carga, inventario, documentos y control de acceso.",
    version="1.20.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(movimientos.router,dependencies=[Depends(restrict_routes)])
app.include_router(catalogos.router,dependencies=[Depends(restrict_routes)])
app.include_router(reportes.router,dependencies=[Depends(restrict_routes)])
app.include_router(respaldos.router)
app.include_router(importaciones.router)
app.include_router(apariencia.router)
app.include_router(auth.router)
app.include_router(usuarios.router,dependencies=[Depends(restrict_routes)])
app.include_router(bascula.router,dependencies=[Depends(restrict_routes)])
app.include_router(bascula_import.router,dependencies=[Depends(restrict_routes)])
app.include_router(documentos.router,dependencies=[Depends(restrict_routes)])
app.include_router(croquis.router,dependencies=[Depends(restrict_routes)])
app.include_router(dashboard.router)

@app.get("/")
def root():
    return {
        "sistema": "ALFARO MARINE - Sistema Logístico",
        "version": "1.20.0",
        "estado": "development",
        "docs": "/docs",
        "health": "/health"
    }

@app.get("/health")
def health():
    return {"status": "ok", "v1": "1.20.0"}
