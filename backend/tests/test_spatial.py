import unittest
from pydantic import ValidationError
from app.spatial import FloorPlan, Geometry, PlanItem, grid, validate_geometry, assigned


class SpatialTests(unittest.TestCase):
    def plan(self, **kwargs):
        return FloorPlan(geometria=Geometry(ancho_m=12,largo_m=15),**kwargs)

    def pallet(self, **kwargs):
        return PlanItem(id='qa',tipo='PALET',movimiento_id='MOV-QA',ancho_m=1.2,largo_m=1.2,**kwargs)

    def test_grid_with_26_pallets_in_five_columns(self):
        items=[self.pallet(fila=i//5,columna=i%5).model_copy(update={'id':f'p{i}'}) for i in range(26)]
        validate_geometry(self.plan(elementos=items))
        self.assertEqual(grid(self.plan().geometria),(10,8))

    def test_overlap_spacing_bounds_and_duplicate_cells(self):
        obj=PlanItem(id='obj',tipo='OBJETO',ancho_m=1,largo_m=1,x_m=.5,y_m=.5)
        for items in ([self.pallet(),obj],[obj.model_copy(update={'x_m':0})],
                      [self.pallet(columna=99)],[self.pallet(),self.pallet().model_copy(update={'id':'other'})],
                      [obj,obj.model_copy(update={'id':'other','x_m':1.55})]):
            with self.assertRaises(ValueError): validate_geometry(self.plan(elementos=items))
        validate_geometry(self.plan(elementos=[obj,obj.model_copy(update={'id':'other','x_m':1.6})]))

    def test_finite_bounded_inputs_and_valid_sources(self):
        for geometry in [dict(ancho_m=float('nan'),largo_m=10),dict(ancho_m=10,largo_m=10,celda_ancho_m=.001,celda_largo_m=.001,separacion_m=0),dict(ancho_m=1,largo_m=1),dict(ancho_m=1000,largo_m=1000,celda_ancho_m=1e-320,separacion_m=0)]:
            with self.assertRaises(ValidationError): Geometry(**geometry)
        with self.assertRaises(ValidationError): PlanItem(id='p',tipo='PALET',ancho_m=1,largo_m=1)
        with self.assertRaises(ValidationError): PlanItem(id='o',tipo='OBJETO',movimiento_id='MOV-QA',ancho_m=1,largo_m=1)

    def test_nonstandard_cargo_is_movable_and_counted_against_its_source(self):
        item=PlanItem(id='special',tipo='ESPECIAL',movimiento_id='MOV-QA',ancho_m=2,largo_m=3,x_m=2,y_m=4)
        validate_geometry(self.plan(elementos=[item]))
        self.assertEqual(assigned([item])['MOV-QA'],1)
        with self.assertRaises(ValidationError): PlanItem(id='s',tipo='ESPECIAL',ancho_m=1,largo_m=1)

    def test_optional_pallet_color_accepts_existing_plans_and_rejects_markup(self):
        self.assertIsNone(self.pallet().color)
        item=self.pallet(color='#C04759')
        self.assertEqual(FloorPlan.model_validate(self.plan(elementos=[item]).model_dump()).elementos[0].color,'#C04759')
        for value in ('red','url(javascript:x)','#abc','<svg>'):
            with self.assertRaises(ValidationError):self.pallet(color=value)

    def test_product_palette_is_additive_bounded_and_strict(self):
        self.assertEqual(self.plan().colores,{})
        plan=self.plan(colores={'["PRD",""]':'#123456'})
        self.assertEqual(FloorPlan.model_validate(plan.model_dump()).colores,plan.colores)
        for colors in ({'x':'url(javascript:x)'},{'x'*301:'#123456'},{str(i):'#123456' for i in range(1001)}):
            with self.assertRaises(ValidationError):self.plan(colores=colors)
