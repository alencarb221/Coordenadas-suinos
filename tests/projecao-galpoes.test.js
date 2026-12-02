const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const curve = require('../curva-arraçoamento.js');

function projectionRenderer() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const start = source.indexOf('function renderProjecaoCargasPlanejadas(');
  const end = source.indexOf('function compareFeedOrders(', start);
  assert.ok(start >= 0 && end > start);
  const elements = new Map();
  const context = {
    document: { getElementById(id) {
      if (!elements.has(id)) elements.set(id, { innerHTML: '', textContent: '', disabled: false });
      return elements.get(id);
    } },
    CurvaArracoamento: curve,
    FEED_PHASES: [{ sigla: 'RSCA', kgPorAnimal: 15 }, { sigla: 'RSC-1', kgPorAnimal: 45 }, { sigla: 'RSC-2', kgPorAnimal: 27 }],
    maxTruckLoadKg: 18000,
    escapeHtml: (value) => String(value),
    formatDateBr: (value) => value.split('-').reverse().join('/'),
    formatDateBrWithWeekday: (value) => value.split('-').reverse().join('/')
  };
  vm.runInNewContext(source.slice(start, end), context);
  return { context, elements };
}

test('todos os galpões somam as cargas; um galpão mostra sua previsão e datas', () => {
  const { context, elements } = projectionRenderer();
  const farm = { animals: 1000 };
  const barns = [{ nome_galpao: 'G1', animais_alojados: 400 }, { nome_galpao: 'G2', animais_alojados: 600 }];
  const orders = [
    { id: 1, galpao: 'G1', data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 },
    { id: 2, galpao: 'G2', data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 }
  ];
  context.renderProjecaoCargasPlanejadas(context.FEED_PHASES.slice(1), orders, farm, barns, '');
  const suggestions = elements.get('projecaoCargasPlanejadasBody').innerHTML;
  assert.equal(elements.get('projecaoCargasDataOuNumero').textContent, 'Carga');
  assert.match(suggestions, /Total do integrado<\/td><td>1<\/td><td>RSC-1<\/td><td>9\.000 kg/);
  assert.match(suggestions, /Total do integrado<\/td><td>2<\/td><td>RSC-2<\/td><td>18\.000 kg/);
  assert.match(suggestions, /Total do integrado<\/td><td>3<\/td><td>RSC-2<\/td><td>9\.000 kg/);
  assert.doesNotMatch(suggestions, /G1|G2/);
  const modal = elements.get('projecaoCargasModalBody').innerHTML;
  assert.equal(suggestions, modal);
  assert.equal(elements.get('projecaoCargasPlanejadasTotal').textContent, '3 cargas · 36.000 kg');
  assert.doesNotMatch(modal, /08\/12\/2026|30\/11\/2026/);
  assert.doesNotMatch(elements.get('projecaoCargasModalInfo').textContent, /Datas teóricas/);
  assert.doesNotMatch(elements.get('projecaoCargasPlanejadasInfo').textContent, /mais de uma carga/);
  context.renderProjecaoCargasPlanejadas(context.FEED_PHASES.slice(1), [orders[0]], farm, barns, 'G1');
  assert.equal(elements.get('projecaoCargasDataOuNumero').textContent, 'Data estimada');
  assert.match(elements.get('projecaoCargasPlanejadasBody').innerHTML, /G1.*08\/12\/2026.*RSC-2.*10\.800 kg/);
  assert.doesNotMatch(elements.get('projecaoCargasPlanejadasBody').innerHTML, /G2/);
  assert.match(elements.get('projecaoCargasModalBody').innerHTML, /G1<\/td><td>1<\/td>/);
  context.renderProjecaoCargasPlanejadas(context.FEED_PHASES.slice(1), orders, farm, barns, '');
  assert.equal(elements.get('projecaoCargasDataOuNumero').textContent, 'Carga');
});

test('total considera pedidos sem galpão e pula fases anteriores à mais avançada', () => {
  const { context, elements } = projectionRenderer();
  const farm = { animals: 1000 };
  const barns = [{ nome_galpao: 'G1', animais_alojados: 400 }, { nome_galpao: 'G2', animais_alojados: 600 }];
  const orders = [
    { id: 1, galpao: 'G1', data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 },
    { id: 2, galpao: 'G2', data_entrega: '2026-11-20', fase: 'RSC-2', quantidade_kg: 5000 },
    { id: 3, galpao: null, data_entrega: '2026-11-21', fase: 'RSC-2', quantidade_kg: 10000 }
  ];
  context.renderProjecaoCargasPlanejadas(context.FEED_PHASES.slice(1), orders, farm, barns, '');
  const suggestions = elements.get('projecaoCargasPlanejadasBody').innerHTML;
  assert.match(suggestions, /Total do integrado<\/td><td>1<\/td><td>RSC-2<\/td><td>12\.000 kg/);
  assert.doesNotMatch(suggestions, /RSC-1|G1|G2/);
  assert.equal(elements.get('projecaoCargasPlanejadasTotal').textContent, '1 carga · 12.000 kg');
});

test('sem galpões cadastrados, a previsão usa o total do integrado', () => {
  const { context, elements } = projectionRenderer();
  const farm = { animals: 1000 };
  const order = { id: 1, galpao: null, data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 };
  context.renderProjecaoCargasPlanejadas(context.FEED_PHASES.slice(1), [order], farm, [], '');
  assert.equal(elements.get('projecaoCargasDataOuNumero').textContent, 'Data estimada');
  assert.match(elements.get('projecaoCargasPlanejadasBody').innerHTML, /23\/11\/2026/);
});

test('relatório de projeção combina cargas programadas com sugestões calculadas na programação', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const start = source.indexOf('function getProjecaoDataRows(');
  const end = source.indexOf('function renderProjecaoCargasPlanejadas(', start);
  assert.ok(start >= 0 && end > start);
  const barns = [{ integrado_nome: 'Fazenda B', nome_galpao: 'G1', animais_alojados: 500 }];
  const context = {
    farms: [
      { name: 'Fazenda A', city: 'Maravilha', animals: 1000 },
      { name: 'Fazenda B', city: 'Xaxim', animals: 500 }
    ],
    galpoes: barns,
    pedidos: [
      { id: 1, integrado_nome: 'Fazenda A', galpao: null, data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 18000 },
      { id: 2, integrado_nome: 'Fazenda B', galpao: 'G1', data_entrega: '2026-11-14', fase: 'RSC-1', quantidade_kg: 9000 }
    ],
    FEED_PHASES: [
      { sigla: 'RSCA', kgPorAnimal: 15 },
      { sigla: 'RSC-1', kgPorAnimal: 45 },
      { sigla: 'RSC-2', kgPorAnimal: 27 }
    ],
    CurvaArracoamento: curve,
    getGalpoesByFarm(name) {
      return barns.filter((barn) => barn.integrado_nome === name);
    },
    getMaxTruckLoadForScope() { return 18000; }
  };
  vm.runInNewContext(source.slice(start, end), context);
  const scheduled = JSON.parse(JSON.stringify(context.getProjecaoDataRows('2026-11-14', '2026-11-14', 'RSC-1')));
  assert.deepEqual(scheduled.map(({ integrated, barn, quantity, source }) => ({ integrated, barn, quantity, source })), [
    { integrated: 'Fazenda A', barn: '', quantity: 18000, source: 'Programada' },
    { integrated: 'Fazenda B', barn: 'G1', quantity: 9000, source: 'Programada' }
  ]);
  const suggested = context.getProjecaoDataRows('2026-11-23', '2026-11-23', 'RSC-1');
  assert.equal(suggested.length, 2);
  assert.equal(suggested[0].integrated, 'Fazenda A');
  assert.equal(suggested[0].quantity, 18000);
  assert.equal(suggested[0].source, 'Carga sugerida');
  assert.equal(suggested[1].integrated, 'Fazenda B');
  assert.equal(suggested[1].barn, 'G1');
  assert.equal(suggested[1].quantity, 13500);

  const period = context.getProjecaoDataRows('2026-11-14', '2026-11-23', 'RSC-1');
  assert.equal(period.length, 4);
  assert.deepEqual(Array.from(period, (row) => row.date), ['2026-11-14', '2026-11-14', '2026-11-23', '2026-11-23']);
  assert.equal(context.getProjecaoDataRows('2026-11-15', '2026-11-22', 'RSC-1').length, 0);
  assert.equal(context.getProjecaoDataRows('2026-11-14', '2026-11-23', 'RSC-2').length, 0);

  const elements = new Map();
  context.document = { getElementById(id) {
    if (!elements.has(id)) elements.set(id, { value: '', innerHTML: '', textContent: '', hidden: false });
    return elements.get(id);
  } };
  context.escapeHtml = String;
  context.formatDateBr = (value) => value.split('-').reverse().join('/');
  const element = (id) => context.document.getElementById(id);
  element('projecaoDataInicio').value = '2026-11-14';
  context.renderProjecaoData();
  assert.match(element('projecaoDataTotal').textContent, /datas inicial e final/);
  assert.equal(element('projecaoDataTotalFoot').hidden, true);

  element('projecaoDataFim').value = '2026-11-13';
  context.renderProjecaoData();
  assert.match(element('projecaoDataTotal').textContent, /data final deve ser/);
  assert.equal(element('projecaoDataTotalFoot').hidden, true);

  element('projecaoDataFim').value = '2026-11-23';
  element('projecaoTipoFiltro').value = 'RSC-1';
  context.renderProjecaoData();
  assert.match(element('projecaoDataTotal').textContent, /2 integrados · 4 cargas · 58\.500 kg/);
  assert.equal(element('projecaoDataTotalKg').textContent, '58.500 kg');
  assert.equal(element('projecaoDataTotalFoot').hidden, false);

  element('projecaoTipoFiltro').value = 'RSC-2';
  context.renderProjecaoData();
  assert.match(element('projecaoDataTableBody').innerHTML, /Nenhuma carga/);
  assert.equal(element('projecaoDataTotalFoot').hidden, true);
});
