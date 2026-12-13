import logging
import os
import time
from sqlalchemy import create_engine, text, event
from fastapi import HTTPException
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.environ["DATABASE_URL"]

engine = create_engine(DATABASE_URL, connect_args={"connect_timeout": 5})
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
# Shared transaction locks serialize a full restore against all API transactions,
# including transactions started after a CRUD helper commits.
MAINTENANCE_LOCK = 684011988
@event.listens_for(SessionLocal, 'after_begin')
def protect_database(session, transaction, connection):
    if not connection.execute(text('SELECT pg_try_advisory_xact_lock_shared(:key)'), {'key': MAINTENANCE_LOCK}).scalar_one():
        raise HTTPException(503, 'Restauración en curso. Espera y vuelve a consultar; no repitas capturas hasta comprobarlas.')

Base = declarative_base()
logger = logging.getLogger(__name__)


def wait_for_database(max_attempts: int = 30, retry_delay: float = 2) -> None:
    """Espera a Docker DNS/PostgreSQL antes del bootstrap, con intentos limitados."""
    if max_attempts < 1 or retry_delay < 0:
        raise ValueError("max_attempts debe ser positivo y retry_delay no negativo")
    for attempt in range(1, max_attempts + 1):
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
            return
        except OperationalError:
            if attempt == max_attempts:
                logger.error("PostgreSQL no disponible tras %s intentos; bootstrap cancelado", max_attempts)
                raise
            logger.warning(
                "PostgreSQL no disponible (intento %s/%s); reintentando en %s s",
                attempt, max_attempts, retry_delay,
            )
            time.sleep(retry_delay)

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
