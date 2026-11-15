const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { project, estimateLoad, scheduleSuggestedLoads, orderAnimals, planSuggestedLoads } = require('../curva-arraçoamento.js');

function csvRow(line) {
  const cells = [];
  let value = '';
  let quoted = false;
  for (const character of line) {
    if (character === '"') quoted = !quoted;
    else if (character === ',' && !quoted) { cells.push(value); value = ''; }
    else value += character;
  }
  cells.push(value);
  return cells;
}

test('curva diária reproduz os 99 dias e fases da planilha a partir do alojamento', () => {
  const file = path.join(__dirname, '..', 'Arquivos', 'TABELA ATUALIZADA ARRAÇOAMENTO - Tabela_04042025.csv');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(2);
  const source = lines.flatMap((line) => {
    const row = csvRow(line);
    return [1, 8].map((column) => ({
      day: Number(row[column]),
      phase: row[column + 2],
      perAnimal: Number(String(row[column + 3] || '').replace(',', '.'))
    })).filter((item) => item.day >= 7 && item.day <= 105);
  }).sort((a, b) => a.day - b.day);
  const result = project('2025-01-01', '2025-01-01', 1);
  assert.equal(source.length, 99);
  for (const [index, row] of result.rows.entries()) {
    const original = source[index];
    assert.equal(row.day, original.day);
    assert.equal(row.perAnimal, original.perAnimal);
    assert.equal(row.phase.replace(/[-\s]/g, ''), original.phase.replace(/\s/g, ''));
  }
});

test('dia de alojamento é dia 7, e transições e datas usam consumo diário', () => {
  const first = project('2025-12-25', '2025-12-25', 1000);
  assert.equal(first.day, 7);
  assert.equal(first.current.phase, 'RSCA');
  assert.equal(first.current.total, 1390);
  assert.equal(first.accumulated, 1390);
  assert.equal(first.phases[1].startDate, '2026-01-04');
  assert.equal(first.phases[1].endDate, '2026-01-27');
  const rsc1 = project('2025-12-25', '2026-01-04', 1000);
  assert.equal(rsc1.day, 17);
  assert.equal(rsc1.current.phase, 'RSC-1');
  assert.equal(rsc1.current.total, 1640);
});

test('futuro e fim da curva não extrapolam consumo', () => {
  const future = project('2025-01-02', '2025-01-01', 10);
  assert.equal(future.status, 'future');
  assert.equal(future.current, null);
  assert.equal(future.accumulated, 0);
  const last = project('2025-01-01', '2025-04-09', 10);
  assert.equal(last.day, 105);
  assert.equal(last.current.phase, 'RST-3');
  assert.ok(Math.abs(last.accumulated - 2365.5) < 1e-8);
  const beyond = project('2025-01-01', '2025-04-10', 10);
  assert.equal(beyond.status, 'finished');
  assert.equal(beyond.current, null);
  assert.equal(beyond.accumulated, last.accumulated);
});

test('valida datas e quantidade de animais', () => {
  assert.throws(() => project('2025-02-29', '2025-03-01', 1), /Data inválida/);
  assert.throws(() => project('2025-01-01', '2025-01-01', -1), /Quantidade/);
  assert.throws(() => project('2025-01-01', '2025-01-01', 1.5), /Quantidade/);
});

test('estima carga pela média da fase e calcula o dia de reposição', () => {
  const result = estimateLoad('2026-11-14', 'RSC-1', 18000, 1000);
  assert.equal(result.dailyPerAnimal, 1.875);
  assert.equal(result.daily, 1875);
  assert.equal(result.days, 9.6);
  assert.equal(result.nextDate, '2026-11-23');
  const exact = estimateLoad('2025-12-25', 'RSC-1', 18750, 1000);
  assert.equal(exact.days, 10);
  assert.equal(exact.nextDate, '2026-01-04');
  const partial = estimateLoad('2025-12-25', 'RSC-1', 1000, 1000);
  assert.equal(partial.nextDate, '2025-12-25');
});

test('a fase determina a média sem depender de idade ou de outras cargas', () => {
  const first = estimateLoad('2025-01-01', 'RSC-2', 18000, 1000);
  assert.ok(Math.abs(first.daily - (26.69 / 12) * 1000) < 1e-8);
  const second = estimateLoad('2025-01-04', 'RSC-2', 18000, 1000);
  assert.equal(first.days, second.days);
  assert.notEqual(first.nextDate, second.nextDate);
});

test('não estima cargas com fase, data, quantidade ou animais inválidos', () => {
  assert.match(estimateLoad('2025-01-01', 'RSC-X', 18000, 1000).error, /Fase/);
  assert.match(estimateLoad('2025-02-29', 'RSC-1', 18000, 1000).error, /Data/);
  assert.match(estimateLoad('2025-01-01', 'RSC-1', 18000, 0).error, /animais/);
  assert.match(estimateLoad('2025-01-01', 'RSC-1', 0, 1000).error, /Quantidade/);
});

test('cargas sugeridas usam a última data e consumo da carga anterior em sequência', () => {
  const orders = [
    { data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 },
    { data_entrega: '2026-10-01', fase: 'RST-3', quantidade_kg: 18000 }
  ];
  const loads = [
    { fase: 'RSC-1', quantidade: 18000 },
    { fase: 'RSC-2', quantidade: 18000 },
    { fase: 'RST-3', quantidade: 18000 }
  ];
  assert.deepEqual(scheduleSuggestedLoads(orders, loads, 1000), {
    dates: ['2026-11-23', '2026-12-02', '2026-12-10'],
    error: ''
  });
  orders[0].quantidade_kg = 18750;
  assert.equal(scheduleSuggestedLoads(orders, loads, 1000).dates[0], '2026-11-24');
});

test('sem pedido ou com última entrega ambígua, não inventa datas', () => {
  const loads = [{ fase: 'RSC-1', quantidade: 18000 }];
  const empty = scheduleSuggestedLoads([], loads, 1000);
  assert.deepEqual(empty.dates, [null]);
  assert.match(empty.error, /Cadastre/);
  const duplicate = scheduleSuggestedLoads([
    { data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 },
    { data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 }
  ], loads, 1000);
  assert.deepEqual(duplicate.dates, [null]);
  assert.match(duplicate.error, /mais de uma carga/);
});

test('falhas de dados interrompem a sequência e preservam datas já calculadas', () => {
  const orders = [{ data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 }];
  const loads = [{ fase: 'desconhecida', quantidade: 18000 }, { fase: 'RSC-1', quantidade: 18000 }];
  const partial = scheduleSuggestedLoads(orders, loads, 1000);
  assert.deepEqual(partial.dates, ['2026-11-23', null]);
  assert.match(partial.error, /Fase/);
  assert.match(scheduleSuggestedLoads(orders, loads, 0).error, /animais/);
  assert.match(scheduleSuggestedLoads([{ ...orders[0], data_entrega: '2026-02-29' }], loads, 1000).error, /data inválida/);
});

test('previsão usa animais do galpão e só usa o total quando não há galpões', () => {
  const barns = [
    { nome_galpao: 'G1', animais_alojados: 400 },
    { nome_galpao: 'G2', animais_alojados: 600 }
  ];
  const first = { galpao: 'G1', data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 };
  const scope = orderAnimals(first, 1000, barns);
  const estimate = estimateLoad(first.data_entrega, first.fase, first.quantidade_kg, scope.animals);
  assert.equal(estimate.daily, 750);
  assert.equal(estimate.days, 24);
  assert.equal(estimate.nextDate, '2026-12-08');
  assert.equal(orderAnimals({ galpao: null }, 1000, []).animals, 1000);
  assert.match(orderAnimals({ galpao: null }, 1000, barns).error, /galpão/);
  assert.match(orderAnimals({ galpao: 'G3' }, 1000, barns).error, /galpão/);
  assert.match(orderAnimals({ galpao: 'G1' }, 1000, [{ ...barns[0], animais_alojados: 0 }]).error, /quantidade/);
  assert.match(orderAnimals({ galpao: 'G1' }, 1000, [barns[0], barns[0]]).error, /duplicidade/);
  assert.match(orderAnimals({ galpao: 'G1' }, 1000, []).error, /galpão/);
});

test('cargas sugeridas e datas são independentes para cada galpão', () => {
  const phases = [{ sigla: 'RSC-1', kgPorAnimal: 45 }, { sigla: 'RSC-2', kgPorAnimal: 27 }];
  const barns = [{ nome_galpao: 'G1', animais_alojados: 400 }, { nome_galpao: 'G2', animais_alojados: 600 }];
  const orders = [
    { galpao: 'G1', data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 },
    { galpao: 'G2', data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 }
  ];
  const all = planSuggestedLoads(phases, 1000, barns, orders, '', 18000);
  assert.deepEqual(all.warnings, []);
  assert.deepEqual(all.plans[0].loads, [{ fase: 'RSC-2', quantidade: 10800 }]);
  assert.deepEqual(all.plans[0].dates, ['2026-12-08']);
  assert.deepEqual(all.plans[1].loads, [{ fase: 'RSC-1', quantidade: 9000 }, { fase: 'RSC-2', quantidade: 16200 }]);
  assert.deepEqual(all.plans[1].dates, ['2026-11-30', '2026-12-08']);
  const filtered = planSuggestedLoads(phases, 1000, barns, [orders[0]], 'G1', 18000);
  assert.deepEqual(filtered.plans, [all.plans[0]]);
  orders[0].quantidade_kg = 9000;
  assert.equal(planSuggestedLoads(phases, 1000, barns, orders, '', 18000).plans[0].dates[0], '2026-11-26');
});

test('cargas sem galpão e animais não distribuídos não são misturados aos galpões', () => {
  const phases = [{ sigla: 'RSC-1', kgPorAnimal: 45 }];
  const barns = [{ nome_galpao: 'G1', animais_alojados: 400 }, { nome_galpao: 'G2', animais_alojados: 0 }];
  const orders = [{ galpao: null, fase: 'RSC-1', quantidade_kg: 18000, data_entrega: '2026-11-14' }];
  const result = planSuggestedLoads(phases, 1000, barns, orders, '', 18000);
  assert.equal(result.plans[0].loads[0].quantidade, 18000);
  assert.equal(result.plans[0].dates[0], null);
  assert.match(result.plans[1].error, /animais/);
  assert.match(result.warnings.join(' '), /não foram incluídas/);
  assert.match(result.warnings.join(' '), /difere/);
  const noBarn = planSuggestedLoads(phases, 1000, [], orders, '', 18000);
  assert.equal(noBarn.plans[0].animals, 1000);
  assert.equal(noBarn.plans[0].dates[0], '2026-11-23');
});
