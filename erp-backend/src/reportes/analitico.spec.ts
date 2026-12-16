import { periodoAnterior, variacion } from './reportes.service';

describe('dashboard analítico: comparación con el período anterior', () => {
  it('el período anterior tiene el mismo largo y termina el día antes', () => {
    expect(periodoAnterior('2026-12-01', '2026-12-31')).toEqual({ desde: '2026-10-31', hasta: '2026-11-30' });
    expect(periodoAnterior('2026-12-14', '2026-12-14')).toEqual({ desde: '2026-12-13', hasta: '2026-12-13' });
    expect(periodoAnterior('2026-03-01', '2026-03-07')).toEqual({ desde: '2026-02-22', hasta: '2026-02-28' });
  });

  it('la variación es porcentual con un decimal y nula sin base', () => {
    expect(variacion(150, 100)).toBe(50);
    expect(variacion(80, 100)).toBe(-20);
    expect(variacion(1, 3)).toBe(-66.7);
    expect(variacion(100, 0)).toBeNull();
    expect(variacion(-50, -100)).toBe(50);
  });
});
