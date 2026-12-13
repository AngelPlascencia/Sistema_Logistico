"""Shared UI palette. Business catalogs and report templates are unaffected."""
import re
from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, field_validator, model_validator
from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import ApplicationAppearance
from ..security import get_current_user, require_roles

router = APIRouter(prefix='/configuracion/apariencia', tags=['Apariencia'])


def luminance(color):
    channels = [int(color[i:i+2], 16) / 255 for i in (1, 3, 5)]
    linear = [c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in channels]
    return sum(c * weight for c, weight in zip(linear, (.2126, .7152, .0722)))


class Palette(BaseModel):
    model_config = ConfigDict(extra='forbid')
    fondo: str = '#ffffff'
    tinta: str = '#111111'

    @field_validator('fondo', 'tinta')
    @classmethod
    def hexadecimal(cls, value):
        if not re.fullmatch(r'#[0-9a-fA-F]{6}', value):
            raise ValueError('Usa un color hexadecimal de seis dígitos.')
        return value.lower()

    @model_validator(mode='after')
    def readable(self):
        a, b = sorted([luminance(self.fondo), luminance(self.tinta)])
        if (b + .05) / (a + .05) < 4.5:
            raise ValueError('Los dos colores deben tener contraste mínimo 4.5:1 para mantener el texto legible.')
        return self


@router.get('', response_model=Palette)
def read_palette(db: Session = Depends(get_db), user=Depends(get_current_user)):
    row = db.get(ApplicationAppearance, 1)
    return Palette(fondo=row.fondo, tinta=row.tinta) if row else Palette()


@router.put('', response_model=Palette)
def write_palette(data: Palette, db: Session = Depends(get_db), user=Depends(require_roles('ADMIN'))):
    statement = insert(ApplicationAppearance).values(id=1, **data.model_dump(), changed_by=user.username)
    db.execute(statement.on_conflict_do_update(index_elements=['id'], set_={
        **data.model_dump(), 'changed_by': user.username, 'changed_at': func.now()}))
    db.commit()
    return data
