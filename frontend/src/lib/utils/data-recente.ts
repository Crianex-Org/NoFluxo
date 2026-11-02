/**
 * Recebe uma lista de datas em formato string/ISO e devolve a mais recente.
 * Sem datas (lista vazia ou ausente) ou caso existam apenas datas inválidas/nulas, devolve null.
 */
export function obterDataMaisRecente(datas: (string | null | undefined)[]): string | null {
  if (!datas || datas.length === 0) return null;

  const datasValidas = datas
    .filter((d): d is string => typeof d === 'string' && d.trim() !== '')
    .map((d) => ({ original: d, tempo: new Date(d).getTime() }))
    .filter((item) => !Number.isNaN(item.tempo));

  if (datasValidas.length === 0) return null;

  const maisRecente = datasValidas.reduce((max, item) =>
    item.tempo > max.tempo ? item : max
  );

  return maisRecente.original;
}