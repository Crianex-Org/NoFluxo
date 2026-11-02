import { describe, it, expect } from 'vitest';
import { obterDataMaisRecente } from './data-recente';

describe('obterDataMaisRecente', () => {
  //CICLO 4  
  it('entre várias datas válidas, devolve a mais recente', () => {
    const datas = [
      '2026-01-10T10:00:00Z',
      '2026-05-20T15:30:00Z',
      '2026-03-15T08:00:00Z',
    ];

    expect(obterDataMaisRecente(datas)).toBe('2026-05-20T15:30:00Z');
  });

  //CICLO 5
  it('lista vazia devolve null', () => {
    expect(obterDataMaisRecente([])).toBeNull();
  });

// CICLO 6
  it('datas ausentes ou inválidas no meio da lista são ignoradas', () => {
    const datasComLixo = [
      null,
      'abc',
      '2026-01-10T10:00:00Z',
      undefined,
      '2026-04-01T12:00:00Z',
    ];

    expect(obterDataMaisRecente(datasComLixo)).toBe('2026-04-01T12:00:00Z');
  });

  it('lista só com datas inválidas devolve null', () => {
    expect(obterDataMaisRecente(['abc', 'invalido'])).toBeNull();
  });

});