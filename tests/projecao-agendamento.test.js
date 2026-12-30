const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const start = source.indexOf("document.getElementById('projecaoPedidoForm').addEventListener('submit'");
const end = source.indexOf("document.getElementById('savePhaseFeeding')", start);
assert.ok(start >= 0 && end > start);
const handlerSource = source.slice(start, end);

function registerAndSubmit(options) {
  let handler;
  let insertedPayload;
  const elements = new Map([
    ['projecaoPedidoGalpao', { value: 'G1' }],
    ['projecaoPedidoData', { value: '2026-12-30' }],
    ['projecaoPedidoFase', { value: 'RSC-1' }],
    ['projecaoPedidoQuantidade', { value: '18000' }],
    ['projecaoPedidoObservacao', { value: '' }],
    ['projecaoPedidoFormError', { textContent: '' }]
  ]);
  const button = { disabled: false, textContent: 'Agendar carga' };
  const form = { querySelector: () => button };
  const pedidos = [];
  const context = {
    document: {
      getElementById(id) {
        if (id === 'projecaoPedidoForm') {
          return {
            addEventListener(eventName, callback) {
              assert.equal(eventName, 'submit');
              handler = callback;
            }
          };
        }
        return elements.get(id);
      }
    },
    getProjecaoFarmName: () => 'Fazenda A',
    farms: [{ name: 'Fazenda A' }],
    getGalpoesByFarm: () => [{ nome_galpao: 'G1' }],
    supabaseClient: {
      from(table) {
        assert.equal(table, 'pedidos_racao');
        return {
          insert(payload) {
            insertedPayload = payload;
            return this;
          },
          select() { return this; },
          single() { return this; },
          abortSignal(signal) { return options.request(signal); }
        };
      }
    },
    pedidos,
    renderRelatorioPedidos() {},
    renderProjecao() {},
    closeProjecaoPedidoModal() {},
    AbortController,
    setTimeout: options.setTimeoutFn || setTimeout,
    clearTimeout: options.clearTimeoutFn || clearTimeout,
    console: { error() {} }
  };
  vm.runInNewContext(handlerSource, context);

  return {
    button,
    elements,
    pedidos,
    get insertedPayload() { return insertedPayload; },
    submit(event = { preventDefault() {}, currentTarget: form }) { return handler(event); }
  };
}

test('prevents duplicate submissions while the request is pending and restores the button on success', async () => {
  let resolveRequest;
  let requestCount = 0;
  const scheduler = registerAndSubmit({
    request() {
      requestCount += 1;
      return new Promise((resolve) => { resolveRequest = resolve; });
    }
  });

  const firstSubmission = scheduler.submit();
  assert.equal(scheduler.button.disabled, true);
  assert.equal(scheduler.button.textContent, 'Agendando...');
  await scheduler.submit();
  assert.equal(requestCount, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(scheduler.insertedPayload)), {
    integrado_nome: 'Fazenda A',
    galpao: 'G1',
    data_entrega: '2026-12-30',
    fase: 'RSC-1',
    quantidade_kg: 18000,
    observacao: null
  });

  resolveRequest({ data: { id: 42, integrado_nome: 'Fazenda A' }, error: null });
  await firstSubmission;
  assert.equal(scheduler.button.disabled, false);
  assert.equal(scheduler.button.textContent, 'Agendar carga');
  assert.equal(scheduler.pedidos[0].id, 42);
});

test('shows network failures and restores the submit button', async () => {
  const scheduler = registerAndSubmit({
    request: () => Promise.reject(new Error('offline'))
  });

  await scheduler.submit();
  assert.match(scheduler.elements.get('projecaoPedidoFormError').textContent, /Verifique sua conexão/);
  assert.equal(scheduler.button.disabled, false);
  assert.equal(scheduler.button.textContent, 'Agendar carga');
});

test('aborts a stalled request and warns that its result must be checked before retrying', async () => {
  let timeoutCallback;
  const scheduler = registerAndSubmit({
    setTimeoutFn(callback, milliseconds) {
      assert.equal(milliseconds, 20000);
      timeoutCallback = callback;
      return 1;
    },
    clearTimeoutFn() {},
    request(signal) {
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }
  });

  const submission = scheduler.submit();
  timeoutCallback();
  await submission;
  assert.match(scheduler.elements.get('projecaoPedidoFormError').textContent, /resultado não foi confirmado/);
  assert.equal(scheduler.button.disabled, false);
});
