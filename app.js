const origin = [-26.7216162, -53.5273722];
let farms = [];

const hasLeaflet = Boolean(window.L);
const L = window.L || {
  divIcon: (options) => options,
  layerGroup: () => ({
    clearLayers() {},
    addTo() { return this; },
    remove() { return this; },
    addLayer() { return this; },
  }),
  marker: () => {
    const marker = {
      addTo() { return marker; },
      bindTooltip() { return marker; },
      remove() { return marker; },
    };
    return marker;
  },
  polyline: () => {
    const polyline = {
      addTo() { return polyline; },
      remove() { return polyline; },
      bringToFront() { return polyline; },
    };
    return polyline;
  },
  latLngBounds: (bounds) => bounds,
};
const emptyLayer = () => ({
  clearLayers() {},
  addTo() { return this; },
  remove() { return this; },
  addLayer() { return this; },
});
const map = hasLeaflet ? L.map('map', { zoomControl: false }).setView(origin, 9) : null;
if (map) {
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri' }).addTo(map);
  L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { attribution: 'Road data &copy; Esri' }).addTo(map);
}

const originIcon = L ? L.divIcon({ className: 'custom-pin origin-pin', html: '<span>F</span>', iconSize: [30, 30], iconAnchor: [15, 15] }) : null;
const primaryIcon = L ? L.divIcon({ className: 'custom-pin primary-pin', html: '<span>A</span>', iconSize: [30, 30], iconAnchor: [15, 15] }) : null;
const possibilityIcon = L ? L.divIcon({ className: 'custom-pin possibility-pin', html: '<span>+</span>', iconSize: [30, 30], iconAnchor: [15, 15] }) : null;
if (map) {
  L.marker(origin, { icon: originIcon, zIndexOffset: 1000 }).addTo(map).bindTooltip('Fábrica de ração · São Miguel do Oeste', { permanent: true, direction: 'top', offset: [0, -14], className: 'selection-label' });
}

const cityLabelLayer = L ? L.layerGroup() : emptyLayer();
let cityLabelData = [];
if (map) map.on('zoomend moveend', renderVisibleCityLabels);
const routeLayer = L ? L.layerGroup().addTo(map) : emptyLayer();
const selectionLayer = L ? L.layerGroup().addTo(map) : emptyLayer();
const possibilityLayer = L ? L.layerGroup().addTo(map) : emptyLayer();
const previewLayer = L ? L.layerGroup().addTo(map) : emptyLayer();
const manualPointLayer = L ? L.layerGroup().addTo(map) : emptyLayer();
const farmOptions = document.getElementById('farmOptions');
const primaryInput = document.getElementById('primary');
const selectedList = document.getElementById('selectedList');
const candidateCount = document.querySelector('.candidate-count');
const selected = [];
let farmsLoaded = false;
let routeAnalysisInProgress = false;
const supabaseClient = window.supabase?.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
let authenticatedDataLoaded = false;
let authenticatedDataPromise = null;
let managementAuthenticated = false;
let pendingManagementView = '';
const LOGIN_EMAILS_STORAGE_KEY = 'coordenadas-suinos-login-emails';
// kg por animal em cada fase, conforme planilha "Phase feeding-Suinos"
const DEFAULT_FEED_PHASES = [
  { label: 'RS Alojamento', sigla: 'RSCA', kgPorAnimal: 15 },
  { label: 'RS Crescimento 1', sigla: 'RSC-1', kgPorAnimal: 45 },
  { label: 'RS Crescimento 2', sigla: 'RSC-2', kgPorAnimal: 27 },
  { label: 'RS Crescimento 3', sigla: 'RSC-3', kgPorAnimal: 49 },
  { label: 'RS Terminação 2', sigla: 'RST-2', kgPorAnimal: 35 },
  { label: 'RS Terminação 3', sigla: 'RST-3', kgPorAnimal: 65 },
];
const DEFAULT_MAX_TRUCK_LOAD_KG = 18000;
const LEGACY_MAX_TRUCK_LOAD_STORAGE_KEY = 'coordenadas-suinos-max-truck-load-kg';
const LEGACY_MAX_TRUCK_LOADS_BY_FARM_STORAGE_KEY = 'coordenadas-suinos-max-truck-loads-by-farm';
const MAX_TRUCK_LOADS_BY_SCOPE_STORAGE_KEY = 'coordenadas-suinos-max-truck-loads-by-scope';
const FEED_PHASES_STORAGE_KEY = 'coordenadas-suinos-phase-feeding';
let FEED_PHASES = loadFeedPhases();
let FEED_CYCLE_KG_POR_ANIMAL = getFeedCycleKgPerAnimal();
let maxTruckLoadsByScope = loadMaxTruckLoadsByScope();
let legacyMaxTruckLoadKg = loadLegacyMaxTruckLoadKg();
let maxTruckLoadKg = DEFAULT_MAX_TRUCK_LOAD_KG;
let baseFarms = [];
let farmRefreshQueued = false;
let pedidos = [];
let galpoes = [];
let ocupacaoViagens = [];
let manualPointSelection = null;
const manualPointColors = {
  1: '#2475b9',
  2: '#2fbf71'
};

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]));
}

function getIntegratedLetter(index) {
  let number = index + 1;
  let label = '';
  while (number > 0) {
    number -= 1;
    label = String.fromCharCode(65 + number % 26) + label;
    number = Math.floor(number / 26);
  }
  return label;
}

function createCandidateIcon(label) {
  return L.divIcon({ className: 'custom-pin candidate-pin', html: `<span>${escapeHtml(label)}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] });
}

function loadFeedPhases() {
  try {
    const saved = JSON.parse(localStorage.getItem(FEED_PHASES_STORAGE_KEY));
    if (Array.isArray(saved) && saved.length === DEFAULT_FEED_PHASES.length && saved.every((phase, index) => phase.sigla === DEFAULT_FEED_PHASES[index].sigla && Number.isFinite(Number(phase.kgPorAnimal)) && Number(phase.kgPorAnimal) >= 0)) {
      return DEFAULT_FEED_PHASES.map((phase, index) => ({ ...phase, kgPorAnimal: Number(saved[index].kgPorAnimal) }));
    }
  } catch (error) {
    console.warn('Não foi possível carregar a configuração de Phase Feeding.', error);
  }
  return DEFAULT_FEED_PHASES.map((phase) => ({ ...phase }));
}

function getMaxTruckLoadScopeKey(farmName, galpaoName = '') {
  return JSON.stringify([farmName, galpaoName || '']);
}

function loadMaxTruckLoadsByScope() {
  try {
    const savedByScope = JSON.parse(localStorage.getItem(MAX_TRUCK_LOADS_BY_SCOPE_STORAGE_KEY) || '{}');
    const savedByFarm = JSON.parse(localStorage.getItem(LEGACY_MAX_TRUCK_LOADS_BY_FARM_STORAGE_KEY) || '{}');
    const capacities = {};
    [savedByScope, savedByFarm].forEach((saved) => {
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
      Object.entries(saved).forEach(([key, value]) => {
        if (!Number.isSafeInteger(value) || value <= 0) return;
        let scopeKey;
        try {
          const parsed = JSON.parse(key);
          scopeKey = Array.isArray(parsed) && parsed.length === 2 && typeof parsed[0] === 'string'
            ? getMaxTruckLoadScopeKey(parsed[0], parsed[1])
            : getMaxTruckLoadScopeKey(key);
        } catch {
          scopeKey = getMaxTruckLoadScopeKey(key);
        }
        if (!(scopeKey in capacities)) capacities[scopeKey] = value;
      });
    });
    return capacities;
  } catch (error) {
    console.warn('Não foi possível carregar as capacidades configuradas por integrado e galpão.', error);
    return {};
  }
}

function loadLegacyMaxTruckLoadKg() {
  try {
    const saved = Number(localStorage.getItem(LEGACY_MAX_TRUCK_LOAD_STORAGE_KEY));
    if (Number.isSafeInteger(saved) && saved > 0) return saved;
  } catch (error) {
    console.warn('Não foi possível migrar a capacidade configurada anteriormente.', error);
  }
  return null;
}

function saveMaxTruckLoadsByScope() {
  try {
    localStorage.setItem(MAX_TRUCK_LOADS_BY_SCOPE_STORAGE_KEY, JSON.stringify(maxTruckLoadsByScope));
    localStorage.removeItem(LEGACY_MAX_TRUCK_LOADS_BY_FARM_STORAGE_KEY);
    localStorage.removeItem(LEGACY_MAX_TRUCK_LOAD_STORAGE_KEY);
    legacyMaxTruckLoadKg = null;
  } catch (error) {
    console.warn('Não foi possível salvar as capacidades configuradas por integrado e galpão.', error);
  }
}

function getMaxTruckLoadForScope(farmName, galpaoName = '') {
  if (!farmName) return DEFAULT_MAX_TRUCK_LOAD_KG;
  const scopeKey = getMaxTruckLoadScopeKey(farmName, galpaoName);
  const saved = maxTruckLoadsByScope[scopeKey];
  if (Number.isSafeInteger(saved) && saved > 0) return saved;
  if (legacyMaxTruckLoadKg) {
    const farmScopeKey = getMaxTruckLoadScopeKey(farmName);
    if (!(farmScopeKey in maxTruckLoadsByScope)) maxTruckLoadsByScope[farmScopeKey] = legacyMaxTruckLoadKg;
    const migrated = legacyMaxTruckLoadKg;
    saveMaxTruckLoadsByScope();
    if (!galpaoName) return migrated;
  }
  return DEFAULT_MAX_TRUCK_LOAD_KG;
}

function getFeedCycleKgPerAnimal() {
  return FEED_PHASES.reduce((total, phase) => total + phase.kgPorAnimal, 0);
}

function renderPhaseFeeding() {
  const body = document.getElementById('phaseFeedingTableBody');
  if (!body) return;
  body.innerHTML = FEED_PHASES.map((phase) => `<tr><td>${escapeHtml(phase.label)}</td><td>${escapeHtml(phase.sigla)}</td><td><input class="phase-feeding-kg" data-sigla="${escapeHtml(phase.sigla)}" type="number" min="0" step="0.01" value="${phase.kgPorAnimal}"></td></tr>`).join('');
}

function renderPhaseSimulation() {
  const animalsInput = document.getElementById('phaseSimulationAnimals').value.trim();
  const animals = Number(animalsInput);
  const body = document.getElementById('phaseSimulationBody');
  const total = document.getElementById('phaseSimulationTotal');
  if (!animalsInput || !Number.isFinite(animals) || animals < 0) {
    body.innerHTML = '<tr><td colspan="2">Informe uma quantidade válida de animais.</td></tr>';
    total.textContent = '—';
    return;
  }
  body.innerHTML = FEED_PHASES.map((phase) => `<tr><td>${escapeHtml(phase.label)}</td><td>${(animals * phase.kgPorAnimal).toLocaleString('pt-BR')} kg</td></tr>`).join('');
  total.textContent = `${(animals * FEED_CYCLE_KG_POR_ANIMAL).toLocaleString('pt-BR')} kg`;
}

function saveFeedPhases() {
  const error = document.getElementById('phaseFeedingError');
  const inputs = Array.from(document.querySelectorAll('.phase-feeding-kg'));
  const values = inputs.map((input) => ({ sigla: input.dataset.sigla, value: Number(input.value) }));
  if (values.some((item) => !Number.isFinite(item.value) || item.value < 0)) {
    error.textContent = 'Informe valores válidos iguais ou maiores que zero.';
    return;
  }
  FEED_PHASES = FEED_PHASES.map((phase) => ({ ...phase, kgPorAnimal: values.find((item) => item.sigla === phase.sigla).value }));
  FEED_CYCLE_KG_POR_ANIMAL = getFeedCycleKgPerAnimal();
  localStorage.setItem(FEED_PHASES_STORAGE_KEY, JSON.stringify(FEED_PHASES.map(({ sigla, kgPorAnimal }) => ({ sigla, kgPorAnimal }))));
  error.textContent = 'Valores salvos com sucesso.';
  renderFeedProjection(Number(document.querySelector('#cadastroGalpoesList .galpao-animais')?.value) || 0);
  renderRacaoTable();
  renderProjecao();
  renderPhaseSimulation();
}

function refreshFarmSources() {
  farms.sort((first, second) => first.name.localeCompare(second.name, 'pt-BR', { sensitivity: 'base' }));
  renderCityLabels();
  renderFarmOptions('');
  document.querySelector('.nav-count').textContent = farms.length;
  document.querySelector('.draft-badge').textContent = `${farms.length} pontos carregados`;
  renderIntegratedTable();
  renderRacaoTable();
  renderProjecaoOptions();
}

function renderCityLabels() {
  const cities = new Map();
  farms.forEach((farm) => {
    const name = String(farm.city || '').trim();
    const coords = farm.coords;
    if (!name || !Array.isArray(coords) || coords.length < 2 || coords.some((coordinate) => coordinate === null || coordinate === '' || !Number.isFinite(Number(coordinate)))) return;

    const key = normalizeText(name);
    const city = cities.get(key) || { name, latitude: 0, longitude: 0, count: 0 };
    city.latitude += Number(coords[0]);
    city.longitude += Number(coords[1]);
    city.count += 1;
    cities.set(key, city);
  });

  cityLabelData = [...cities.values()].map((city) => ({
    name: city.name.toLocaleLowerCase('pt-BR')
      .replace(/(^|\s)(\S)/g, (_, space, letter) => `${space}${letter.toLocaleUpperCase('pt-BR')}`)
      .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (word) => word.toLocaleLowerCase('pt-BR')),
    coords: [city.latitude / city.count, city.longitude / city.count],
    count: city.count,
  }));
  renderVisibleCityLabels();
}

function renderVisibleCityLabels() {
  if (!map) return;
  cityLabelLayer.clearLayers();
  if (map.getZoom() < 9) {
    map.removeLayer(cityLabelLayer);
    return;
  }

  const bounds = map.getBounds();
  const padding = map.getZoom() >= 11 ? 9 : 18;
  const placedLabels = [];
  cityLabelData
    .filter((city) => bounds.contains(city.coords))
    .sort((first, second) => second.count - first.count || first.name.localeCompare(second.name, 'pt-BR'))
    .forEach((city) => {
      const point = map.latLngToContainerPoint(city.coords);
      const width = Math.min(150, Math.max(36, city.name.length * 6));
      const height = 18;
      const overlaps = placedLabels.some((placed) => (
        Math.abs(point.x - placed.x) < (width + placed.width) / 2 + padding
        && Math.abs(point.y - placed.y) < (height + placed.height) / 2 + padding
      ));
      if (overlaps) return;

      placedLabels.push({ x: point.x, y: point.y, width, height });
      const icon = L.divIcon({
        className: 'city-label-icon',
        html: `<span>${escapeHtml(city.name)}</span>`,
        iconSize: [1, 1],
        iconAnchor: [0, 0],
      });
      L.marker(city.coords, {
        icon,
        interactive: false,
        keyboard: false,
        zIndexOffset: -100,
      }).addTo(cityLabelLayer);
    });
  if (!map.hasLayer(cityLabelLayer)) cityLabelLayer.addTo(map);
}

function renderFarmOptions(query) {
  const normalizedQuery = normalizeText(query);
  farmOptions.innerHTML = '';
  if (!normalizedQuery) return;
  farms.filter((farm) => [farm.name, farm.city].some((value) => normalizeText(value).includes(normalizedQuery))).forEach((farm) => {
    const option = document.createElement('option');
    option.value = `${farm.name} · ${farm.city}`;
    farmOptions.appendChild(option);
  });
}

function scheduleFarmRefresh() {
  if (farmRefreshQueued) return;
  farmRefreshQueued = true;
  requestAnimationFrame(() => {
    farmRefreshQueued = false;
    refreshFarmSources();
  });
}

function renderMapSelection() {
  selectionLayer.clearLayers();
  possibilityLayer.clearLayers();
  routeLayer.clearLayers();
  updateTypingPreview();
}

// Mostra um pino no mapa (sem rótulo fixo, só no hover) para o que está sendo digitado nos campos de busca
function updateTypingPreview() {
  previewLayer.clearLayers();
  const primaryFarm = findFarm(primaryInput.value);
  if (primaryFarm) {
    L.marker(primaryFarm.coords, { icon: primaryIcon, zIndexOffset: 950 }).addTo(previewLayer).bindTooltip(`${escapeHtml(primaryFarm.name)} · ${escapeHtml(primaryFarm.city)}`, { direction: 'top', offset: [0, -14], className: 'selection-label' });
  }
  let candidateIndex = selected.length;
  document.querySelectorAll('.candidate-input').forEach((input) => {
    const farm = findFarm(input.value);
    if (farm && farm.name !== primaryFarm?.name && !selected.some((item) => item.name === farm.name)) {
      const label = getIntegratedLetter(candidateIndex + 1);
      L.marker(farm.coords, { icon: createCandidateIcon(label), zIndexOffset: 950 }).addTo(previewLayer).bindTooltip(`${label} · ${escapeHtml(farm.name)} · ${escapeHtml(farm.city)}`, { direction: 'top', offset: [0, -14], className: 'selection-label' });
      candidateIndex += 1;
    }
  });
}

function renderRoutePoints(primaryFarm, selectedCandidates) {
  selectionLayer.clearLayers();
  previewLayer.clearLayers();
  L.marker(primaryFarm.coords, { icon: primaryIcon, zIndexOffset: 1000 }).addTo(selectionLayer).bindTooltip(`A · ${escapeHtml(primaryFarm.name)} · ${escapeHtml(primaryFarm.city)}`, { direction: 'top', offset: [0, -14], className: 'selection-label' });
  selectedCandidates.forEach((farm, index) => {
    const label = getIntegratedLetter(index + 1);
    L.marker(farm.coords, { icon: createCandidateIcon(label), zIndexOffset: 1000 }).addTo(selectionLayer).bindTooltip(`${label} · ${escapeHtml(farm.name)} · ${escapeHtml(farm.city)}`, { direction: 'top', offset: [0, -14], className: 'selection-label' });
  });
}

function normalizeText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

function isTpLabel(value) {
  return /^tp(?:\s*\d+)?$/.test(normalizeText(value));
}

function formatDateBr(isoDate) {
  const [year, month, day] = String(isoDate || '').split('-');
  return year && month && day ? `${day}/${month}/${year}` : '—';
}

function formatDateBrWithWeekday(isoDate) {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '—';
  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 || date.getDate() !== Number(day)) return '—';
  const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' }).format(date);
  return `${formatDateBr(isoDate)} · ${weekday}`;
}

function parseBrazilianNumber(value) {
  const text = String(value ?? '').replace(/\s/g, '').replace('%', '').trim();
  if (!text) return NaN;
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    return lastComma > lastDot ? Number(text.replace(/\./g, '').replace(',', '.')) : Number(text.replace(/,/g, ''));
  }
  if (lastComma >= 0) {
    const decimals = text.length - lastComma - 1;
    return decimals === 3 ? Number(text.replace(',', '')) : Number(text.replace(',', '.'));
  }
  if (lastDot >= 0) {
    const decimals = text.length - lastDot - 1;
    return decimals === 3 ? Number(text.replace('.', '')) : Number(text);
  }
  return Number(text);
}

function parseOccupancyPercent(value) {
  const text = String(value || '').trim();
  const hasPercent = text.includes('%');
  const normalized = text.replace('%', '').trim();
  const number = normalized.includes(',')
    ? Number(normalized.replace(/\./g, '').replace(',', '.'))
    : Number(normalized);
  return hasPercent ? number : (number <= 2 ? number * 100 : number);
}

function formatOccupancyText(value) {
  const text = String(value || '').trim();
  if (text.includes('%')) return text;
  const number = Number(text);
  if (!Number.isFinite(number)) return '';
  return `${(number <= 2 ? number * 100 : number).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

function parseOcupacaoCsv(csv) {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim());
  const headers = parseCsvLine(lines.shift()).map((header) => header.trim());
  return lines.map((line) => {
    const values = parseCsvLine(line);
    const row = Object.fromEntries(headers.map((header, index) => [header, values[index] || '']));
    return {
      filial: row.Filial,
      viagem: row.Viagem,
      ocupacaoTexto: formatOccupancyText(row['% Aprov Ocup Ração']),
      ocupacao: parseOccupancyPercent(row['% Aprov Ocup Ração']),
      peso: parseBrazilianNumber(row['Peso Bruto Viagem']),
      capacidade: parseBrazilianNumber(row['Lotação Máxima'])
    };
  }).filter((viagem) => Number.isFinite(viagem.ocupacao) && Number.isFinite(viagem.peso) && Number.isFinite(viagem.capacidade));
}

function parseOcupacaoRows(rows) {
  if (!rows.length) return [];
  const headerRowIndex = rows.findIndex((row) => {
    const headers = row.map((header) => normalizeText(header));
    return headers.some((header) => header === 'filial') && headers.some((header) => header === 'viagem');
  });
  if (headerRowIndex < 0) return [];
  const headers = rows[headerRowIndex].map((header) => normalizeText(header));
  const findColumn = (...names) => headers.findIndex((header) => names.some((name) => header === normalizeText(name) || header.includes(normalizeText(name))));
  const filialIndex = findColumn('Filial');
  const viagemIndex = findColumn('Viagem');
  const ocupacaoIndex = findColumn('% Aprov Ocup Ração', 'Aprov Ocup Ração', 'Ocupação Ração');
  const pesoIndex = findColumn('Peso Bruto Viagem', 'Peso Bruto');
  const capacidadeIndex = findColumn('Lotação Máxima', 'Lotacao Maxima', 'Capacidade');
  if ([filialIndex, viagemIndex, ocupacaoIndex, pesoIndex, capacidadeIndex].some((index) => index < 0)) return [];
  return rows.slice(headerRowIndex + 1).map((row) => {
    const ocupacaoOriginal = String(row[ocupacaoIndex] ?? '').trim();
    return {
      filial: String(row[filialIndex] ?? '').trim(),
      viagem: String(row[viagemIndex] ?? '').trim(),
      ocupacaoTexto: formatOccupancyText(ocupacaoOriginal),
      ocupacao: parseOccupancyPercent(ocupacaoOriginal),
      peso: parseBrazilianNumber(row[pesoIndex]),
      capacidade: parseBrazilianNumber(row[capacidadeIndex])
    };
  }).filter((viagem) => viagem.filial && viagem.viagem && Number.isFinite(viagem.ocupacao) && Number.isFinite(viagem.peso) && Number.isFinite(viagem.capacidade));
}

function combineOcupacaoViagens(viagens) {
  const combinedByKey = new Map();
  let duplicateCount = 0;
  viagens.forEach((viagem) => {
    const key = `${viagem.filial}||${viagem.viagem}`;
    const existing = combinedByKey.get(key);
    if (existing) {
      // mesma viagem em mais de uma linha = carga combinada: soma o peso, mantém a maior capacidade informada
      existing.peso += viagem.peso;
      existing.capacidade = Math.max(existing.capacidade, viagem.capacidade);
      duplicateCount += 1;
    } else {
      combinedByKey.set(key, { ...viagem });
    }
  });
  const combined = Array.from(combinedByKey.values()).map((viagem) => {
    const ocupacao = viagem.capacidade ? (viagem.peso / viagem.capacidade) * 100 : 0;
    return { ...viagem, ocupacao, ocupacaoTexto: `${ocupacao.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%` };
  });
  return { combined, duplicateCount };
}

function occupancyRating(value) {
  if (value >= 95) return { label: 'Excelente', className: 'occupancy-excellent' };
  if (value >= 90) return { label: 'Boa', className: 'occupancy-good' };
  if (value >= 75) return { label: 'Média', className: 'occupancy-warning' };
  if (value >= 50) return { label: 'Baixa', className: 'occupancy-low' };
  return { label: 'Péssima', className: 'occupancy-poor' };
}

function getFilteredOcupacao() {
  const pesoMin = Number(document.getElementById('ocupacaoFiltroPesoMin')?.value);
  const pesoMax = Number(document.getElementById('ocupacaoFiltroPesoMax')?.value);
  const faixa = document.getElementById('ocupacaoFiltroFaixa')?.value || '';
  const faixaClasses = { excelente: 'occupancy-excellent', boa: 'occupancy-good', media: 'occupancy-warning', baixa: 'occupancy-low', pessima: 'occupancy-poor' };
  return ocupacaoViagens.filter((viagem) => {
    if (Number.isFinite(pesoMin) && document.getElementById('ocupacaoFiltroPesoMin').value && viagem.peso < pesoMin) return false;
    if (Number.isFinite(pesoMax) && document.getElementById('ocupacaoFiltroPesoMax').value && viagem.peso > pesoMax) return false;
    if (faixa && occupancyRating(viagem.ocupacao).className !== faixaClasses[faixa]) return false;
    return true;
  });
}

function renderOcupacaoExcel() {
  const body = document.getElementById('ocupacaoExcelTableBody');
  if (!body) return;
  document.getElementById('ocupacaoDadosTotal').textContent = `${ocupacaoViagens.length.toLocaleString('pt-BR')} viagens`;
  body.innerHTML = ocupacaoViagens.map((viagem) => `<tr><td>${escapeHtml(viagem.filial)}</td><td>${escapeHtml(viagem.viagem)}</td><td>${escapeHtml(viagem.ocupacaoTexto)}</td><td>${viagem.peso.toLocaleString('pt-BR')} kg</td><td>${viagem.capacidade.toLocaleString('pt-BR')} kg</td></tr>`).join('') || '<tr><td colspan="5">Nenhuma viagem encontrada.</td></tr>';
}

function carregarOcupacaoColada() {
  const input = document.getElementById('ocupacaoDadosColados');
  const text = input.value.trim();
  if (!text) {
    document.getElementById('ocupacaoArquivoStatus').textContent = 'Cole os dados do Excel antes de carregar.';
    return;
  }
  const separator = text.includes('\t') ? '\t' : ',';
  const rows = text.split(/\r?\n/).filter((line) => line.trim()).map((line) => separator === '\t' ? line.split('\t').map((value) => value.trim()) : parseCsvLine(line));
  const parsedViagens = parseOcupacaoRows(rows);
  if (!parsedViagens.length) {
    document.getElementById('ocupacaoArquivoStatus').textContent = 'Não encontrei as cinco colunas esperadas nos dados colados.';
    return;
  }
  const { combined: viagens, duplicateCount } = combineOcupacaoViagens(parsedViagens);
  ocupacaoViagens = viagens;
  document.getElementById('ocupacaoArquivoStatus').textContent = duplicateCount
    ? `${viagens.length.toLocaleString('pt-BR')} viagens carregadas (${duplicateCount.toLocaleString('pt-BR')} carga${duplicateCount === 1 ? '' : 's'} combinada${duplicateCount === 1 ? '' : 's'} somada${duplicateCount === 1 ? '' : 's'} por número de viagem). A análise usa somente os dados colados.`
    : `${viagens.length.toLocaleString('pt-BR')} viagens carregadas. A análise usa somente os dados colados.`;
  renderOcupacao();
}

function limparOcupacao() {
  ocupacaoViagens = [];
  document.getElementById('ocupacaoDadosColados').value = '';
  document.getElementById('ocupacaoArquivoStatus').textContent = 'Cole os dados do Excel para começar.';
  renderOcupacao();
}

function renderOcupacaoAnalise() {
  const viagens = getFilteredOcupacao();
  const totalPeso = viagens.reduce((sum, viagem) => sum + viagem.peso, 0);
  const totalCapacidade = viagens.reduce((sum, viagem) => sum + viagem.capacidade, 0);
  const media = totalCapacidade ? (totalPeso / totalCapacidade) * 100 : 0;
  document.getElementById('ocupacaoViagens').textContent = viagens.length.toLocaleString('pt-BR');
  document.getElementById('ocupacaoExcelentes').textContent = viagens.filter((viagem) => viagem.ocupacao >= 95).length.toLocaleString('pt-BR');
  document.getElementById('ocupacaoBoas').textContent = viagens.filter((viagem) => viagem.ocupacao >= 90 && viagem.ocupacao < 95).length.toLocaleString('pt-BR');
  document.getElementById('ocupacaoMedias').textContent = viagens.filter((viagem) => viagem.ocupacao >= 75 && viagem.ocupacao < 90).length.toLocaleString('pt-BR');
  document.getElementById('ocupacaoBaixas').textContent = viagens.filter((viagem) => viagem.ocupacao >= 50 && viagem.ocupacao < 75).length.toLocaleString('pt-BR');
  document.getElementById('ocupacaoPessimas').textContent = viagens.filter((viagem) => viagem.ocupacao < 50).length.toLocaleString('pt-BR');
  document.getElementById('ocupacaoPesoResumo').textContent = totalPeso.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  document.getElementById('ocupacaoCapacidadeResumo').textContent = totalCapacidade.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  document.getElementById('ocupacaoCapacidadeBar').style.width = `${Math.min(100, media)}%`;
  document.getElementById('ocupacaoResumoTexto').textContent = `${media.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% da capacidade total foi aproveitada no filtro atual.`;

  const faixas = [
    { label: 'Excelente · 95% ou mais', count: viagens.filter((viagem) => viagem.ocupacao >= 95).length, color: 'excellent' },
    { label: 'Boa · 90% a 94%', count: viagens.filter((viagem) => viagem.ocupacao >= 90 && viagem.ocupacao < 95).length, color: 'good' },
    { label: 'Média · 75% a 89%', count: viagens.filter((viagem) => viagem.ocupacao >= 75 && viagem.ocupacao < 90).length, color: 'warning' },
    { label: 'Baixa · 50% a 74%', count: viagens.filter((viagem) => viagem.ocupacao >= 50 && viagem.ocupacao < 75).length, color: 'low' },
    { label: 'Péssima · abaixo de 50%', count: viagens.filter((viagem) => viagem.ocupacao < 50).length, color: 'poor' }
  ];
  const maxFaixa = Math.max(...faixas.map((faixa) => faixa.count), 1);
  document.getElementById('ocupacaoFaixas').innerHTML = faixas.map((faixa) => `<div class="occupancy-bar-item"><div><span>${faixa.label}</span><strong>${faixa.count}</strong></div><div class="occupancy-bar-track"><i class="occupancy-bar-fill ${faixa.color}" style="width:${(faixa.count / maxFaixa) * 100}%"></i></div></div>`).join('');
  document.getElementById('ocupacaoTabelaTotal').textContent = `${viagens.length} viagem${viagens.length === 1 ? '' : 's'}`;
  document.getElementById('ocupacaoTableBody').innerHTML = viagens.map((viagem) => {
    const rating = occupancyRating(viagem.ocupacao);
    return `<tr><td>${escapeHtml(viagem.filial)}</td><td>${escapeHtml(viagem.viagem)}</td><td><strong>${viagem.ocupacao.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%</strong></td><td>${viagem.peso.toLocaleString('pt-BR')} kg</td><td>${viagem.capacidade.toLocaleString('pt-BR')} kg</td><td><span class="occupancy-status ${rating.className}">${rating.label}</span></td></tr>`;
  }).join('') || '<tr><td colspan="6">Nenhuma viagem encontrada.</td></tr>';
}

function renderOcupacao() {
  renderOcupacaoExcel();
  renderOcupacaoAnalise();
}

function parseCsvLine(line) {
  const values = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && line[index + 1] === '"' && quoted) { value += '"'; index += 1; }
    else if (character === '"') quoted = !quoted;
    else if (character === ',' && !quoted) { values.push(value.trim()); value = ''; }
    else value += character;
  }
  values.push(value.trim());
  return values;
}

function parseCoordinate(value) {
  const match = String(value || '').replace(/\u00a0/g, ' ').match(/(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const coords = [Number(match[1]), Number(match[2])];
  return coords[0] >= -34 && coords[0] <= -25 && coords[1] >= -58 && coords[1] <= -48 ? coords : null;
}

function integratedName(name) {
  return String(name || '')
    .replace(/\s*(?:-\s*)?(?:\(\s*)?GP\s*0*\d+\s*(?:\))?\s*$/i, '')
    .replace(/\s+TP\s*\d+\s*$/i, '')
    .trim();
}

function googleMapsPointUrl([latitude, longitude]) {
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}

function googleMapsDirectionsUrl(points) {
  const [start, ...rest] = points;
  const destination = rest[rest.length - 1];
  const waypoints = rest.slice(0, -1);
  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  url.searchParams.set('origin', start.join(','));
  url.searchParams.set('destination', destination.join(','));
  if (waypoints.length) url.searchParams.set('waypoints', waypoints.map((point) => point.join(',')).join('|'));
  url.searchParams.set('travelmode', 'driving');
  return url.toString();
}

async function loadFarms() {
  if (!supabaseClient) throw new Error('Configuração do Supabase não carregada');
  const { data, error } = await supabaseClient.from('integrados').select('nome, cidade, latitude, longitude, animais_alojados, fase_racao').order('nome');
  if (error) throw error;
  const remoteFarms = data.map((row) => ({ name: row.nome, city: row.cidade, coords: [row.latitude, row.longitude], animals: row.animais_alojados || 0, phase: row.fase_racao || '' }));
  farms = remoteFarms;
  baseFarms = farms;
  refreshFarmSources();
  farmsLoaded = true;
  primaryInput.placeholder = 'Digite o nome do integrado';
  document.querySelectorAll('.candidate-input').forEach((input) => { input.placeholder = 'Digite para adicionar'; });
}

function renderIntegratedTable() {
  const body = document.getElementById('integratedTableBody');
  if (!body) return;
    const query = normalizeText(document.getElementById('integratedSearch')?.value || '');
  const visibleFarms = farms.filter((farm) => [farm.name, farm.city].some((value) => normalizeText(value).includes(query)));
  document.getElementById('integratedTotal').textContent = `${visibleFarms.length} de ${farms.length} integrados`;
  body.innerHTML = visibleFarms.map((farm) => `<tr><td><span class="table-dot"></span>${escapeHtml(farm.name)}</td><td>${escapeHtml(farm.city)}</td><td>${farm.coords[0].toFixed(6)}</td><td>${farm.coords[1].toFixed(6)}</td><td><a class="table-action" href="${googleMapsPointUrl(farm.coords)}" target="_blank" rel="noopener">Google Maps</a></td><td class="table-actions"><button class="table-action edit-integrated" type="button" data-name="${escapeHtml(farm.name)}">Editar</button><button class="table-action delete-integrated" type="button" data-name="${escapeHtml(farm.name)}">Excluir</button></td></tr>`).join('');
}

function renderRacaoTable() {
  const body = document.getElementById('racaoTableBody');
  if (!body) return;
    const query = normalizeText(document.getElementById('racaoSearch')?.value || '');
  const cadastrados = farms.filter((farm) => (farm.animals || 0) > 0);
  const visibleFarms = cadastrados.filter((farm) => [farm.name, farm.city].some((value) => normalizeText(value).includes(query)));
  document.getElementById('racaoTotal').textContent = `${visibleFarms.length} de ${cadastrados.length} integrados`;
  body.innerHTML = visibleFarms.map((farm) => {
    const totalCiclo = (farm.animals || 0) * FEED_CYCLE_KG_POR_ANIMAL;
    return `<tr><td><span class="table-dot"></span>${escapeHtml(farm.name)}</td><td>${escapeHtml(farm.city)}</td><td>${farm.animals || 0}</td><td>${totalCiclo ? `${totalCiclo.toLocaleString('pt-BR')} kg` : '—'}</td><td class="table-actions"><button class="table-action edit-racao" type="button" data-name="${escapeHtml(farm.name)}">Editar</button></td></tr>`;
  }).join('') || '<tr><td colspan="5">Nenhum integrado cadastrado ainda.</td></tr>';
}

function renderFeedProjection(animals) {
  renderFeedProjectionInto('cadastroProjecaoBody', 'cadastroTotalCiclo', animals);
}

function renderFeedProjectionInto(bodyId, totalId, animals) {
  const body = document.getElementById(bodyId);
  body.innerHTML = FEED_PHASES.map((phase) => `<tr><td>${escapeHtml(phase.label)}</td><td>${phase.kgPorAnimal}</td><td>${(animals * phase.kgPorAnimal).toLocaleString('pt-BR')} kg</td></tr>`).join('');
  document.getElementById(totalId).innerHTML = `${(animals * FEED_CYCLE_KG_POR_ANIMAL).toLocaleString('pt-BR')} <small>kg</small>`;
}

function loadFarmIntoCadastro(farm) {
  document.getElementById('cadastroIntegrado').value = farm.name;
  const farmGalpoes = getGalpoesByFarm(farm.name);
  const list = document.getElementById('cadastroGalpoesList');
  list.innerHTML = '';
  if (farmGalpoes.length) farmGalpoes.forEach((galpao) => addGalpaoRow(galpao.nome_galpao, galpao.animais_alojados));
  else addGalpaoRow('', 0);
  updateCadastroGalpoesTotal();
}

function getGalpoesByFarm(name) {
  return galpoes.filter((galpao) => galpao.integrado_nome === name);
}

let racaoDetalheFarmName = '';

function openRacaoDetalheModal(farm) {
  racaoDetalheFarmName = farm.name;
  document.getElementById('racaoDetalheModal').hidden = false;
  document.getElementById('racaoDetalheTitle').textContent = farm.name;
  document.getElementById('racaoDetalheFormError').textContent = '';
  const list = document.getElementById('racaoDetalheGalpoesList');
  list.innerHTML = '';
  const farmGalpoes = getGalpoesByFarm(farm.name);
  if (farmGalpoes.length) farmGalpoes.forEach((galpao) => addGalpaoRow(galpao.nome_galpao, galpao.animais_alojados, 'racaoDetalheGalpoesList', updateRacaoDetalhe));
  else addGalpaoRow('', farm.animals || 0, 'racaoDetalheGalpoesList', updateRacaoDetalhe);
  updateRacaoDetalhe();
}

function updateRacaoDetalhe() {
  const total = updateGalpoesTotal('racaoDetalheGalpoesList', 'racaoDetalheGalpoesTotal');
  renderFeedProjectionInto('racaoDetalheProjecaoBody', 'racaoDetalheTotalCiclo', total);
}

function closeRacaoDetalheModal() {
  document.getElementById('racaoDetalheModal').hidden = true;
  racaoDetalheFarmName = '';
}

async function loadGalpoes() {
  if (!supabaseClient) return;
  const pageSize = 1000;
  const data = [];
  for (let from = 0; ; from += pageSize) {
    const { data: page, error } = await supabaseClient
      .from('galpoes_racao')
      .select('id, integrado_nome, nome_galpao, animais_alojados')
      .order('nome_galpao')
      .order('id')
      .range(from, from + pageSize - 1);
    if (error) throw error;
    data.push(...(page || []));
    if (!page || page.length < pageSize) break;
  }
  galpoes = data.filter((galpao) => !isTpLabel(galpao.nome_galpao));
}

function addGalpaoRow(nome = '', animais = '', listId = 'cadastroGalpoesList', onChange = updateCadastroGalpoesTotal) {
  const list = document.getElementById(listId);
  const row = document.createElement('div');
  row.className = 'galpao-row';
  row.innerHTML = `<input type="text" class="galpao-nome" placeholder="Nome do galpão (opcional)" value="${escapeHtml(nome)}"><input type="number" class="galpao-animais" min="0" step="1" placeholder="Animais alojados" value="${animais}"><button type="button" class="remove-galpao" aria-label="Remover galpão">×</button>`;
  row.querySelector('.remove-galpao').addEventListener('click', () => { row.remove(); onChange(); });
  row.querySelector('.galpao-animais').addEventListener('input', onChange);
  list.appendChild(row);
}

function updateGalpoesTotal(listId, totalId) {
  const total = Array.from(document.querySelectorAll(`#${listId} .galpao-animais`)).reduce((sum, input) => sum + (Number(input.value) || 0), 0);
  document.getElementById(totalId).textContent = `Total: ${total.toLocaleString('pt-BR')} animais`;
  return total;
}

function updateCadastroGalpoesTotal() {
  return updateGalpoesTotal('cadastroGalpoesList', 'cadastroGalpoesTotal');
}

function renderProjecaoOptions() {
  const select = document.getElementById('projecaoSelect');
  if (!select) return;
  const previousValue = select.value;
  const cadastrados = farms.filter((farm) => (farm.animals || 0) > 0).sort((first, second) => first.name.localeCompare(second.name, 'pt-BR', { sensitivity: 'base' }));
  const options = document.getElementById('projecaoFarmOptions');
  const query = normalizeText(previousValue);
  const matches = query
    ? cadastrados.filter((farm) => [farm.name, farm.city].some((value) => normalizeText(value).includes(query)))
    : cadastrados;
  options.innerHTML = matches.map((farm) => `<option value="${escapeHtml(farm.name)} · ${escapeHtml(farm.city)}"></option>`).join('');
}

function getProjecaoFarmName() {
  const input = document.getElementById('projecaoSelect');
  const selectedFarm = farms.find((farm) => `${farm.name} · ${farm.city}` === input.value.trim());
  return selectedFarm?.name || '';
}

function renderProjecaoGalpaoOptions() {
  const select = document.getElementById('projecaoGalpaoSelect');
  const farmName = getProjecaoFarmName();
  const farmGalpoes = getGalpoesByFarm(farmName);
  select.innerHTML = '<option value="">Todos os galpões (total)</option>' + farmGalpoes.map((galpao) => `<option value="${escapeHtml(galpao.nome_galpao)}">${escapeHtml(galpao.nome_galpao)}</option>`).join('');
}

function renderProjecao() {
  const chart = document.getElementById('projecaoChart');
  const empty = document.getElementById('projecaoEmpty');
  const rscaInfo = document.getElementById('projecaoRscaInfo');
  if (!chart || !empty) return;
  const name = getProjecaoFarmName();
  const galpaoFiltro = document.getElementById('projecaoGalpaoSelect').value;
  const farm = farms.find((item) => item.name === name);
  const agendarButton = document.getElementById('openProjecaoPedido');
  const agendamento = document.getElementById('projecaoAgendamento');
  if (agendamento) agendamento.hidden = !farm;
  if (agendarButton) agendarButton.disabled = !farm;
  if (!farm) {
    chart.innerHTML = '';
    rscaInfo.textContent = '';
    empty.hidden = false;
    document.getElementById('projecaoTotalCiclo').innerHTML = '— <small>kg</small>';
    document.getElementById('projecaoProgramada').innerHTML = '— <small>kg</small>';
    document.getElementById('projecaoRestante').innerHTML = '— <small>kg</small>';
    document.getElementById('projecaoAnimaisAlojados').textContent = '—';
    renderProjecaoCargasPlanejadas([], []);
    return;
  }
  empty.hidden = true;
  const farmGalpoes = getGalpoesByFarm(farm.name);
  const animals = galpaoFiltro
    ? (farmGalpoes.find((galpao) => galpao.nome_galpao === galpaoFiltro)?.animais_alojados || 0)
    : (farm.animals || 0);
  if (agendarButton) agendarButton.disabled = false;
  const farmPedidos = pedidos
    .filter((pedido) => pedido.integrado_nome === farm.name && (!galpaoFiltro || pedido.galpao === galpaoFiltro))
    .sort(compareFeedOrders);
  const [rscaPhase, ...chartPhases] = FEED_PHASES;
  rscaInfo.textContent = `${rscaPhase.sigla} (${rscaPhase.label}): ${(animals * rscaPhase.kgPorAnimal).toLocaleString('pt-BR')} kg — apenas informativo, o alojamento é controlado por outro sistema.`;
  const phaseData = CurvaArracoamento.phaseProjection(chartPhases, animals, farmPedidos);
  const maxValue = Math.max(...phaseData.flatMap((phase) => [phase.total, phase.programado, phase.falta]), 1);
  const legend = '<div class="chart-legend"><span><i class="legend-total"></i>Total da fase</span><span><i class="legend-programado"></i>Programado</span><span><i class="legend-falta"></i>Falta enviar</span></div>';
  chart.innerHTML = legend + '<div class="chart-columns">' + phaseData.map((phase) => `<div class="chart-group"><div class="chart-vbars">${[['total', phase.total], ['programado', phase.programado], ['falta', phase.falta]].map(([kind, value]) => `<div class="chart-vbar"><span class="chart-bar-value">${value.toLocaleString('pt-BR')}</span><div class="chart-bar-track"><div class="chart-bar-fill fill-${kind}" style="height:${Math.round((value / maxValue) * 100)}%"></div></div></div>`).join('')}</div><div class="chart-group-label">${escapeHtml(phase.sigla)} · ${escapeHtml(phase.label)}</div></div>`).join('') + '</div>';
  const totalCiclo = animals * FEED_CYCLE_KG_POR_ANIMAL;
  const programada = farmPedidos.reduce((total, pedido) => total + Number(pedido.quantidade_kg), 0);
  const restante = Math.max(0, totalCiclo - programada);
  document.getElementById('projecaoAnimaisAlojados').textContent = animals.toLocaleString('pt-BR');
  document.getElementById('projecaoTotalCiclo').innerHTML = `${totalCiclo.toLocaleString('pt-BR')} <small>kg</small>`;
  document.getElementById('projecaoProgramada').innerHTML = `${programada.toLocaleString('pt-BR')} <small>kg</small>`;
  document.getElementById('projecaoRestante').innerHTML = `${restante.toLocaleString('pt-BR')} <small>kg</small>`;
  renderProjecaoCargasPlanejadas(phaseData, farmPedidos, farm, farmGalpoes, galpaoFiltro);
}

function getProjecaoDataRows(startDate, endDate, phaseFilter = '') {
  const rows = [];
  farms.forEach((farm) => {
    const farmGalpoes = getGalpoesByFarm(farm.name);
    const farmPedidos = pedidos.filter((pedido) => pedido.integrado_nome === farm.name);
    farmPedidos.forEach((pedido) => {
      if (!pedido.data_entrega || pedido.data_entrega < startDate || pedido.data_entrega > endDate || (phaseFilter && pedido.fase !== phaseFilter)) return;
      rows.push({
        integrated: farm.name,
        city: farm.city || '',
        barn: pedido.galpao || '',
        date: pedido.data_entrega,
        phase: pedido.fase || '',
        quantity: Number(pedido.quantidade_kg),
        source: 'Programada'
      });
    });

    const scopes = farmGalpoes.length ? farmGalpoes.map((galpao) => galpao.nome_galpao) : [''];
    scopes.forEach((barnName) => {
      const { plans } = CurvaArracoamento.planSuggestedLoads(
        FEED_PHASES.slice(1),
        farm.animals || 0,
        farmGalpoes,
        farmPedidos,
        barnName,
        getMaxTruckLoadForScope(farm.name, barnName)
      );
      plans.forEach((plan) => plan.loads.forEach((load, index) => {
        if (!plan.dates[index] || plan.dates[index] < startDate || plan.dates[index] > endDate || (phaseFilter && load.fase !== phaseFilter)) return;
        rows.push({
          integrated: farm.name,
          city: farm.city || '',
          barn: plan.name || '',
          date: plan.dates[index],
          phase: load.fase,
          quantity: load.quantidade,
          source: 'Carga sugerida'
        });
      }));
    });
  });
  return rows.sort((first, second) =>
    first.date.localeCompare(second.date)
    || first.integrated.localeCompare(second.integrated, 'pt-BR', { sensitivity: 'base' })
    || first.barn.localeCompare(second.barn, 'pt-BR', { sensitivity: 'base' })
    || first.phase.localeCompare(second.phase, 'pt-BR', { sensitivity: 'base' }));
}

function renderProjecaoData() {
  const body = document.getElementById('projecaoDataTableBody');
  const total = document.getElementById('projecaoDataTotal');
  const foot = document.getElementById('projecaoDataTotalFoot');
  const startDate = document.getElementById('projecaoDataInicio').value;
  const endDate = document.getElementById('projecaoDataFim').value;
  const phase = document.getElementById('projecaoTipoFiltro').value;
  foot.hidden = true;
  if (!startDate || !endDate) {
    total.textContent = 'Selecione as datas inicial e final para ver a projeção.';
    body.innerHTML = '<tr><td colspan="7">Selecione as datas inicial e final para ver os integrados com carga programada ou prevista.</td></tr>';
    return;
  }
  if (endDate < startDate) {
    total.textContent = 'A data final deve ser igual ou posterior à data inicial.';
    body.innerHTML = '<tr><td colspan="7">Corrija o período selecionado.</td></tr>';
    return;
  }
  const rows = getProjecaoDataRows(startDate, endDate, phase);
  if (!rows.length) {
    total.textContent = '0 integrados';
    body.innerHTML = '<tr><td colspan="7">Nenhuma carga programada ou prevista para os filtros selecionados.</td></tr>';
    return;
  }
  body.innerHTML = rows.map((row) => `<tr><td>${escapeHtml(row.integrated)}</td><td>${escapeHtml(row.city || '—')}</td><td>${escapeHtml(row.barn || '—')}</td><td>${formatDateBr(row.date)}</td><td>${escapeHtml(row.phase || '—')}</td><td>${row.quantity.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} kg</td><td>${escapeHtml(row.source)}</td></tr>`).join('');
  const totalKg = rows.reduce((sum, row) => sum + row.quantity, 0);
  const totalFarms = new Set(rows.map((row) => row.integrated)).size;
  total.textContent = `${totalFarms} integrado${totalFarms === 1 ? '' : 's'} · ${rows.length} carga${rows.length === 1 ? '' : 's'} · ${totalKg.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} kg`;
  document.getElementById('projecaoDataTotalKg').textContent = `${totalKg.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} kg`;
  foot.hidden = false;
}

function renderProjecaoCargasPlanejadas(phaseData, farmPedidos, farm = null, farmGalpoes = [], galpaoFiltro = '') {
  const body = document.getElementById('projecaoCargasPlanejadasBody');
  const pedidosBody = document.getElementById('projecaoPedidosPlanejadosBody');
  const pedidosTotal = document.getElementById('projecaoPedidosTotal');
  const total = document.getElementById('projecaoCargasPlanejadasTotal');
  const modalBody = document.getElementById('projecaoCargasModalBody');
  const modalPedidosBody = document.getElementById('projecaoPedidosModalBody');
  const modalPedidosTotal = document.getElementById('projecaoPedidosModalTotal');
  const modalTotal = document.getElementById('projecaoCargasModalTotal');
  const modalInfo = document.getElementById('projecaoCargasModalInfo');
  const visualizarButton = document.getElementById('openProjecaoCargasModal');
  const info = document.getElementById('projecaoCargasPlanejadasInfo');
  if (!body) return;
  const mostrarDatas = !farmGalpoes.length || Boolean(galpaoFiltro);
  document.getElementById('projecaoCargasDataOuNumero').textContent = mostrarDatas ? 'Data estimada' : 'Carga';
  if (visualizarButton) visualizarButton.disabled = !phaseData.length;
  if (pedidosTotal) pedidosTotal.textContent = `${farmPedidos.length} carga${farmPedidos.length === 1 ? '' : 's'}`;
  if (modalPedidosTotal) modalPedidosTotal.textContent = `${farmPedidos.length} carga${farmPedidos.length === 1 ? '' : 's'}`;
  if (pedidosBody) {
    pedidosBody.innerHTML = farmPedidos.map((pedido) => `<tr><td>${formatDateBrWithWeekday(pedido.data_entrega)}</td><td>${escapeHtml(pedido.galpao || '—')}</td><td>${escapeHtml(pedido.fase || '—')}</td><td>${Number(pedido.quantidade_kg).toLocaleString('pt-BR')} kg</td><td class="table-actions"><button class="table-action edit-pedido" type="button" data-id="${pedido.id}">Editar</button><button class="table-action delete-integrated delete-pedido" type="button" data-id="${pedido.id}">Excluir</button></td></tr>`).join('') || `<tr><td colspan="5">${phaseData.length ? 'Nenhuma carga agendada para este filtro.' : 'Selecione um integrado.'}</td></tr>`;
  }
  if (modalPedidosBody) {
    modalPedidosBody.innerHTML = farmPedidos.map((pedido) => `<tr><td>${formatDateBrWithWeekday(pedido.data_entrega)}</td><td>${escapeHtml(pedido.galpao || '—')}</td><td>${escapeHtml(pedido.fase || '—')}</td><td>${Number(pedido.quantidade_kg).toLocaleString('pt-BR')} kg</td></tr>`).join('') || `<tr><td colspan="4">${phaseData.length ? 'Nenhuma carga agendada para este filtro.' : 'Selecione um integrado.'}</td></tr>`;
  }
  if (!phaseData.length) {
    body.innerHTML = '<tr><td colspan="4">Selecione um integrado.</td></tr>';
    if (total) total.textContent = '0 cargas · 0 kg';
    if (modalBody) modalBody.innerHTML = '<tr><td colspan="4">Selecione um integrado.</td></tr>';
    if (modalTotal) modalTotal.textContent = '0 cargas · 0 kg';
    if (info) info.textContent = '';
    if (modalInfo) modalInfo.textContent = '';
    return;
  }
  const agregado = farmGalpoes.length > 0 && !galpaoFiltro;
  const { plans, warnings } = CurvaArracoamento.planSuggestedLoads(FEED_PHASES.slice(1), farm.animals, farmGalpoes, farmPedidos, galpaoFiltro, maxTruckLoadKg, agregado);
  const cargas = plans.flatMap((plan) => plan.loads);
  const totalKg = cargas.reduce((sum, carga) => sum + carga.quantidade, 0);
  if (total) total.textContent = `${cargas.length} carga${cargas.length === 1 ? '' : 's'} · ${totalKg.toLocaleString('pt-BR')} kg`;
  if (modalTotal) modalTotal.textContent = `${cargas.length} carga${cargas.length === 1 ? '' : 's'} · ${totalKg.toLocaleString('pt-BR')} kg`;
  const vazio = '<tr><td colspan="4">Todas as fases já estão totalmente programadas.</td></tr>';
  let numeroCarga = 0;
  const cargasNumeradas = plans.map((plan) => {
    if (!plan.loads.length && plan.error) return `<tr><td>${escapeHtml(plan.name || 'Total do integrado')}</td><td>—</td><td>—</td><td>—</td></tr>`;
    return plan.loads.map((carga) => `<tr><td>${escapeHtml(plan.name || 'Total do integrado')}</td><td>${++numeroCarga}</td><td>${escapeHtml(carga.fase)}</td><td>${carga.quantidade.toLocaleString('pt-BR')} kg</td></tr>`).join('');
  }).join('') || vazio;
  body.innerHTML = mostrarDatas ? plans.map((plan) => {
    if (!plan.loads.length && plan.error) return `<tr><td>${escapeHtml(plan.name || 'Total do integrado')}</td><td>Sem previsão</td><td>—</td><td>—</td></tr>`;
    return plan.loads.map((carga, index) => `<tr><td>${escapeHtml(plan.name || 'Total do integrado')}</td><td>${plan.dates[index] ? formatDateBr(plan.dates[index]) : 'Sem previsão'}</td><td>${escapeHtml(carga.fase)}</td><td>${carga.quantidade.toLocaleString('pt-BR')} kg</td></tr>`).join('');
  }).join('') || vazio : cargasNumeradas;
  if (modalBody) modalBody.innerHTML = cargasNumeradas;
  const errors = plans.filter((plan) => plan.error).map((plan) => `${plan.name || 'Total do integrado'}: ${plan.error}`);
  const textoInfo = 'Datas teóricas por galpão, a partir de sua última entrega programada e do consumo médio diário da fase. Sem galpões cadastrados, usa o total do integrado. Cada duração é arredondada para baixo em dias completos. Não considera estoque existente, outras cargas, troca de fase durante o consumo ou prazo de entrega. Sugestões não são agendadas automaticamente.' + [...warnings, ...errors].map((message) => ` ${message}`).join('');
  const modalErrors = plans.filter((plan) => plan.error && !plan.loads.length).map((plan) => `${plan.name || 'Total do integrado'}: ${plan.error}`);
  const textoNumerado = `Sugestões calculadas pelo saldo de cada fase ${agregado ? 'para o total do integrado' : 'do filtro selecionado'}; não são agendadas automaticamente.` + [...warnings, ...modalErrors].map((message) => ` ${message}`).join('');
  if (info) info.textContent = mostrarDatas ? textoInfo : `${textoNumerado} Selecione um galpão para ver a previsão de datas.`;
  if (modalInfo) modalInfo.textContent = textoNumerado;
}

function compareFeedOrders(first, second) {
  const firstPhase = FEED_PHASES.findIndex((phase) => phase.sigla === first.fase);
  const secondPhase = FEED_PHASES.findIndex((phase) => phase.sigla === second.fase);
  if (firstPhase !== secondPhase) return (firstPhase < 0 ? FEED_PHASES.length : firstPhase) - (secondPhase < 0 ? FEED_PHASES.length : secondPhase);
  const dateOrder = String(first.data_entrega || '').localeCompare(String(second.data_entrega || ''));
  return dateOrder || String(first.id || '').localeCompare(String(second.id || ''));
}

async function loadPedidos() {
  if (!supabaseClient) return;
  const pageSize = 1000;
  const data = [];
  for (let from = 0; ; from += pageSize) {
    const { data: page, error } = await supabaseClient
      .from('pedidos_racao')
      .select('id, integrado_nome, galpao, data_entrega, quantidade_kg, fase, observacao')
      .order('data_entrega', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    data.push(...(page || []));
    if (!page || page.length < pageSize) break;
  }
  pedidos = data.map((pedido) => ({ ...pedido, galpao: isTpLabel(pedido.galpao) ? null : pedido.galpao }));
}

function openPedidoModal(pedido) {
  document.getElementById('pedidoModal').hidden = false;
  document.getElementById('pedidoEditId').value = pedido.id;
  document.getElementById('pedidoEditIntegrado').value = pedido.integrado_nome;
  populateGalpaoSelect(document.getElementById('pedidoEditGalpao'), pedido.integrado_nome, pedido.galpao || '');
  document.getElementById('pedidoEditData').value = pedido.data_entrega;
  document.getElementById('pedidoEditFase').value = pedido.fase || '';
  document.getElementById('pedidoEditQuantidade').value = pedido.quantidade_kg;
  document.getElementById('pedidoEditObservacao').value = pedido.observacao || '';
  document.getElementById('pedidoEditFormError').textContent = '';
}

function closePedidoModal() {
  document.getElementById('pedidoModal').hidden = true;
}

function renderRelatorioPedidos() {
  const body = document.getElementById('relatorioTableBody');
  if (!body) return;
  const hasDate = Boolean(document.getElementById('relatorioFiltroData').value);
  document.querySelectorAll('.relatorio-extra-filter').forEach((cell) => { cell.hidden = !hasDate; });
  document.getElementById('relatorioTotalFoot').hidden = !hasDate;
  if (!hasDate) {
    document.getElementById('relatorioTotal').textContent = 'Selecione uma data para ver o relatório';
    body.innerHTML = '<tr><td colspan="7">Selecione uma data de entrega para ver o relatório.</td></tr>';
    return;
  }
  const { filtered } = getRelatorioPedidos();
  document.getElementById('relatorioTotal').textContent = `${filtered.length} pedido${filtered.length === 1 ? '' : 's'}`;
  body.innerHTML = filtered.map((pedido) => `<tr><td>${formatDateBr(pedido.data_entrega)}</td><td>${escapeHtml(pedido.fase || '—')}</td><td>${Number(pedido.quantidade_kg).toLocaleString('pt-BR')} kg</td><td>${escapeHtml(pedido.observacao || '—')}</td><td><span class="table-dot"></span>${escapeHtml(pedido.integrado_nome)}</td><td>${escapeHtml(pedido.galpao || '—')}</td><td>${escapeHtml(farms.find((farm) => farm.name === pedido.integrado_nome)?.city || '—')}</td></tr>`).join('') || '<tr><td colspan="7">Nenhum pedido para este filtro.</td></tr>';
  const totalQuantidade = filtered.reduce((sum, pedido) => sum + Number(pedido.quantidade_kg), 0);
  const totalIntegrados = new Set(filtered.map((pedido) => pedido.integrado_nome)).size;
  document.getElementById('relatorioTotalQuantidade').textContent = `${totalQuantidade.toLocaleString('pt-BR')} kg`;
  document.getElementById('relatorioTotalIntegrados').textContent = `${totalIntegrados} integrado${totalIntegrados === 1 ? '' : 's'}`;
}

function getRelatorioPedidos() {
  const filterData = document.getElementById('relatorioFiltroData').value;
  if (!filterData) return { filtered: [] };
  const filterIntegrado = normalizeText(document.getElementById('relatorioFiltroIntegrado').value);
  const filterGalpao = normalizeText(document.getElementById('relatorioFiltroGalpao').value);
  const filterCidade = normalizeText(document.getElementById('relatorioFiltroCidade').value);
  const filterFase = normalizeText(document.getElementById('relatorioFiltroFase').value);
  const filterQuantidade = document.getElementById('relatorioFiltroQuantidade').value.trim();
  const filterObservacao = normalizeText(document.getElementById('relatorioFiltroObservacao').value);
  const filtered = pedidos.filter((pedido) => {
    if (pedido.data_entrega !== filterData) return false;
    if (filterIntegrado && !normalizeText(pedido.integrado_nome).includes(filterIntegrado)) return false;
    if (filterGalpao && !normalizeText(pedido.galpao || '').includes(filterGalpao)) return false;
    const cidade = farms.find((farm) => farm.name === pedido.integrado_nome)?.city || '';
    if (filterCidade && !normalizeText(cidade).includes(filterCidade)) return false;
    if (filterFase && !normalizeText(pedido.fase || '').includes(filterFase)) return false;
    if (filterQuantidade && !String(pedido.quantidade_kg).includes(filterQuantidade)) return false;
    if (filterObservacao && !normalizeText(pedido.observacao || '').includes(filterObservacao)) return false;
    return true;
  });
  return { filtered: filtered.sort(compareFeedOrders) };
}

function validateRelatorioExport() {
  const { filtered } = getRelatorioPedidos();
  if (!filtered.length) { window.alert('Não há pedidos para os filtros selecionados.'); return null; }
  return { filtered };
}

async function saveReportFile(blob, filename, description, mimeType, extension) {
  if (window.showSaveFilePicker) {
    try {
      const fileHandle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description, accept: { [mimeType]: [extension] } }]
      });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
      window.alert('Não foi possível salvar o arquivo selecionado.');
      return;
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

async function exportRelatorioExcel() {
  const report = validateRelatorioExport();
  if (!report || !window.XLSX) return;
  const rows = report.filtered.map((pedido) => ({
    'Data de entrega': formatDateBr(pedido.data_entrega),
    Ração: pedido.fase || '—',
    'Quantidade (kg)': Number(pedido.quantidade_kg),
    Observação: pedido.observacao || '—',
    Integrado: pedido.integrado_nome,
    Galpão: pedido.galpao || '',
    Cidade: farms.find((farm) => farm.name === pedido.integrado_nome)?.city || ''
  }));
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Relatório');
  const fileData = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([fileData], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  await saveReportFile(blob, `relatorio-pedidos-${new Date().toISOString().slice(0, 10)}.xlsx`, 'Planilha Excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx');
}

function openIntegratedModal(farm) {
  document.getElementById('integratedModal').hidden = false;
  document.getElementById('modalTitle').textContent = farm ? 'Editar integrado' : 'Novo integrado';
  document.getElementById('integratedId').value = farm?.name || '';
  document.getElementById('integratedName').value = farm?.name || '';
  document.getElementById('integratedCity').value = farm?.city || '';
  document.getElementById('integratedLatitude').value = farm?.coords[0] ?? '';
  document.getElementById('integratedLongitude').value = farm?.coords[1] ?? '';
  document.getElementById('integratedFormError').textContent = '';
  document.getElementById('integratedName').focus();
}

function closeIntegratedModal() {
  document.getElementById('integratedModal').hidden = true;
}

function showView(view) {
  const protectedViews = ['integratedView', 'racaoView', 'ocupacaoView'];
  if (protectedViews.includes(view) && !managementAuthenticated) {
    pendingManagementView = view;
    showAuthForm('loginForm');
    return;
  }

  const routeView = document.getElementById('routeView');
  const integratedView = document.getElementById('integratedView');
  const racaoView = document.getElementById('racaoView');
  const ocupacaoView = document.getElementById('ocupacaoView');
  const isRouteView = view === 'rota';

  if (routeView) routeView.hidden = !isRouteView;
  if (integratedView) integratedView.hidden = view !== 'integratedView';
  if (racaoView) racaoView.hidden = view !== 'racaoView';
  if (ocupacaoView) ocupacaoView.hidden = view !== 'ocupacaoView';

  document.querySelectorAll('.nav-item[data-view]').forEach((item) => item.classList.toggle('active', item.dataset.view === view));
  if (view === 'integratedView') renderIntegratedTable();
  else if (view === 'racaoView') renderRacaoTable();
  else if (view === 'ocupacaoView') renderOcupacao();
  else if (map) setTimeout(() => map.invalidateSize(), 0);
}

document.querySelectorAll('.nav-item[data-view]').forEach((item) => item.addEventListener('click', (event) => {
  event.preventDefault();
  showView(item.dataset.view);
}));
document.getElementById('integratedSearch').addEventListener('input', renderIntegratedTable);
document.getElementById('racaoSearch').addEventListener('input', renderRacaoTable);
['ocupacaoFiltroPesoMin', 'ocupacaoFiltroPesoMax'].forEach((id) => document.getElementById(id).addEventListener('input', renderOcupacaoAnalise));
document.getElementById('ocupacaoFiltroFaixa').addEventListener('change', renderOcupacaoAnalise);
document.getElementById('carregarOcupacaoColada').addEventListener('click', carregarOcupacaoColada);
document.getElementById('limparOcupacao').addEventListener('click', limparOcupacao);
document.querySelectorAll('.occupancy-tab').forEach((tab) => tab.addEventListener('click', () => {
  document.querySelectorAll('.occupancy-tab').forEach((item) => item.classList.toggle('active', item === tab));
  document.querySelectorAll('.occupancy-panel').forEach((panel) => { panel.hidden = panel.id !== tab.dataset.occupancyTab; });
}));
document.addEventListener('input', (event) => {
  if (event.target.matches('input[list="farmOptions"]')) {
    renderFarmOptions(event.target.value);
    updateTypingPreview();
  }
});

document.querySelectorAll('.subnav-tab').forEach((tab) => tab.addEventListener('click', () => {
  document.querySelectorAll('.subnav-tab').forEach((item) => item.classList.toggle('active', item === tab));
  document.querySelectorAll('.racao-panel').forEach((panel) => { panel.hidden = panel.id !== tab.dataset.racaoTab; });
  if (tab.dataset.racaoTab === 'racaoPanelProjecao') { renderProjecaoOptions(); renderProjecaoGalpaoOptions(); renderProjecao(); }
  if (tab.dataset.racaoTab === 'racaoPanelProjecaoData') renderProjecaoData();
  if (tab.dataset.racaoTab === 'racaoPanelRelatorio') renderRelatorioPedidos();
  if (tab.dataset.racaoTab === 'racaoPanelPhaseFeeding') { renderPhaseFeeding(); renderPhaseSimulation(); }
}));

document.getElementById('projecaoSelect').addEventListener('input', () => { renderProjecaoOptions(); renderProjecaoGalpaoOptions(); syncMaxTruckLoadForSelectedFarm(); renderProjecao(); });
document.getElementById('projecaoSelect').addEventListener('change', () => { renderProjecaoGalpaoOptions(); syncMaxTruckLoadForSelectedFarm(); renderProjecao(); });
document.getElementById('projecaoGalpaoSelect').addEventListener('change', () => { syncMaxTruckLoadForSelectedFarm(); renderProjecao(); });
document.getElementById('projecaoDataInicio').addEventListener('input', renderProjecaoData);
document.getElementById('projecaoDataFim').addEventListener('input', renderProjecaoData);
document.getElementById('projecaoTipoFiltro').addEventListener('change', renderProjecaoData);
const maxTruckLoadInput = document.getElementById('projecaoMaxCargaKg');
maxTruckLoadInput.value = String(maxTruckLoadKg);
maxTruckLoadInput.disabled = true;
function syncMaxTruckLoadForSelectedFarm() {
  const farmName = getProjecaoFarmName();
  const galpaoName = document.getElementById('projecaoGalpaoSelect').value;
  maxTruckLoadKg = getMaxTruckLoadForScope(farmName, galpaoName);
  maxTruckLoadInput.value = String(maxTruckLoadKg);
  maxTruckLoadInput.disabled = !farmName;
}
maxTruckLoadInput.addEventListener('change', () => {
  const value = Number(maxTruckLoadInput.value);
  const farmName = getProjecaoFarmName();
  if (!farmName || !Number.isSafeInteger(value) || value <= 0) {
    maxTruckLoadInput.value = String(maxTruckLoadKg);
    return;
  }
  maxTruckLoadKg = value;
  const galpaoName = document.getElementById('projecaoGalpaoSelect').value;
  maxTruckLoadsByScope[getMaxTruckLoadScopeKey(farmName, galpaoName)] = value;
  saveMaxTruckLoadsByScope();
  renderProjecao();
});

function openProjecaoCargasModal() {
  const farmName = getProjecaoFarmName();
  const farm = farms.find((item) => item.name === farmName);
  if (!farm) return;
  const galpao = document.getElementById('projecaoGalpaoSelect').value;
  document.getElementById('projecaoCargasModalResumo').textContent = `${farm.name} · ${galpao || 'Todos os galpões'} · Máx. ${maxTruckLoadKg.toLocaleString('pt-BR')} kg por carga`;
  document.getElementById('projecaoCargasModal').hidden = false;
}

function closeProjecaoCargasModal() {
  document.getElementById('projecaoCargasModal').hidden = true;
}

function readTableRows(tbodyId) {
  return [...document.querySelectorAll(`#${tbodyId} tr`)]
    .map((row) => [...row.children].map((cell) => cell.textContent.trim()))
    .filter((cells) => cells.length > 1);
}

async function exportProjecaoCargasPdf() {
  if (!window.jspdf?.jsPDF) {
    alert('Biblioteca de PDF não carregada. Verifique a conexão e recarregue a página.');
    return;
  }
  const resumo = document.getElementById('projecaoCargasModalResumo').textContent;
  const pedidos = readTableRows('projecaoPedidosModalBody');
  const cargas = readTableRows('projecaoCargasModalBody');
  if (!pedidos.length && !cargas.length) {
    alert('Não há cargas para exportar.');
    return;
  }
  const doc = new window.jspdf.jsPDF({ orientation: 'portrait' });
  doc.setFontSize(14);
  doc.text('Cargas do lote', 14, 16);
  doc.setFontSize(10);
  doc.text(resumo, 14, 23);
  const headStyles = { fillColor: [35, 117, 99] };
  let startY = 29;
  if (pedidos.length) {
    doc.text('Cargas programadas', 14, startY + 4);
    doc.autoTable({ startY: startY + 7, head: [['Entrega', 'Galpão', 'Fase', 'Quantidade']], body: pedidos, styles: { fontSize: 9 }, headStyles });
    startY = doc.lastAutoTable.finalY + 8;
  }
  if (cargas.length) {
    doc.text(`Cargas sugeridas · ${document.getElementById('projecaoCargasModalTotal').textContent}`, 14, startY + 4);
    doc.autoTable({ startY: startY + 7, head: [['Galpão', 'Carga', 'Fase', 'Quantidade']], body: cargas, styles: { fontSize: 9 }, headStyles });
  }
  const slug = resumo.split('·')[0].trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'integrado';
  const filename = `cargas-${slug}-${new Date().toISOString().slice(0, 10)}.pdf`;
  await saveReportFile(doc.output('blob'), filename, 'Arquivo PDF', 'application/pdf', '.pdf');
}

document.getElementById('exportProjecaoCargasPdf').addEventListener('click', exportProjecaoCargasPdf);
document.getElementById('openProjecaoCargasModal').addEventListener('click', openProjecaoCargasModal);
document.getElementById('closeProjecaoCargasModal').addEventListener('click', closeProjecaoCargasModal);
document.getElementById('projecaoCargasModal').addEventListener('click', (event) => {
  if (event.target.id === 'projecaoCargasModal') closeProjecaoCargasModal();
});

function openProjecaoPedidoModal() {
  const farmName = getProjecaoFarmName();
  const farm = farms.find((item) => item.name === farmName);
  if (!farm) return;
  const galpaoFiltro = document.getElementById('projecaoGalpaoSelect').value;
  document.getElementById('projecaoPedidoModal').hidden = false;
  document.getElementById('projecaoPedidoIntegrado').value = farm.name;
  populateGalpaoSelect(document.getElementById('projecaoPedidoGalpao'), farm.name, galpaoFiltro);
  document.getElementById('projecaoPedidoData').value = '';
  document.getElementById('projecaoPedidoFase').value = '';
  document.getElementById('projecaoPedidoQuantidade').value = '';
  document.getElementById('projecaoPedidoObservacao').value = '';
  document.getElementById('projecaoPedidoFormError').textContent = '';
}

function closeProjecaoPedidoModal() {
  document.getElementById('projecaoPedidoModal').hidden = true;
}

document.getElementById('openProjecaoPedido').addEventListener('click', openProjecaoPedidoModal);
document.getElementById('closeProjecaoPedido').addEventListener('click', closeProjecaoPedidoModal);
document.getElementById('cancelProjecaoPedido').addEventListener('click', closeProjecaoPedidoModal);
document.getElementById('projecaoPedidoModal').addEventListener('click', (event) => { if (event.target.id === 'projecaoPedidoModal') closeProjecaoPedidoModal(); });

document.getElementById('projecaoPedidoForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitButton = event.currentTarget.querySelector('button[type="submit"]');
  if (submitButton?.disabled) return;
  const farmName = getProjecaoFarmName();
  const farm = farms.find((item) => item.name === farmName);
  const galpao = document.getElementById('projecaoPedidoGalpao').value;
  const data = document.getElementById('projecaoPedidoData').value;
  const fase = document.getElementById('projecaoPedidoFase').value;
  const quantidade = Number(document.getElementById('projecaoPedidoQuantidade').value);
  const observacao = document.getElementById('projecaoPedidoObservacao').value.trim();
  const error = document.getElementById('projecaoPedidoFormError');
  error.textContent = '';
  if (!farm) { error.textContent = 'Selecione um integrado na projeção.'; return; }
  if (getGalpoesByFarm(farm.name).length && !galpao) { error.textContent = 'Selecione o galpão.'; return; }
  if (!data) { error.textContent = 'Informe a data da entrega.'; return; }
  if (!fase) { error.textContent = 'Informe o tipo de ração.'; return; }
  if (!Number.isFinite(quantidade) || quantidade <= 0) { error.textContent = 'Informe uma quantidade de ração válida.'; return; }

  if (!supabaseClient) {
    error.textContent = 'Não foi possível conectar ao sistema. Atualize a página e tente novamente.';
    return;
  }

  const originalButtonText = submitButton?.textContent;
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = 'Agendando...';
  }
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 20000);
  let inserted;
  try {
    const result = await supabaseClient
      .from('pedidos_racao')
      .insert({ integrado_nome: farm.name, galpao: galpao || null, data_entrega: data, fase, quantidade_kg: quantidade, observacao: observacao || null })
      .select()
      .single()
      .abortSignal(controller.signal);
    if (timedOut) {
      error.textContent = 'A solicitação demorou demais e o resultado não foi confirmado. Verifique a lista de cargas antes de tentar novamente.';
      return;
    }
    if (result.error) {
      console.error('Erro ao agendar carga de ração:', result.error);
      error.textContent = `Não foi possível agendar a carga. Detalhes: ${result.error.message}`;
      return;
    }
    inserted = result.data;
  } catch (requestError) {
    console.error('Erro ao enviar agendamento da carga de ração:', requestError);
    error.textContent = timedOut
      ? 'A solicitação demorou demais e o resultado não foi confirmado. Verifique a lista de cargas antes de tentar novamente.'
      : `Não foi possível enviar o agendamento. Verifique sua conexão e tente novamente.${requestError?.message ? ` Detalhes: ${requestError.message}` : ''}`;
    return;
  } finally {
    clearTimeout(timeout);
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = originalButtonText;
    }
  }

  if (!inserted) {
    error.textContent = 'O sistema não confirmou o agendamento. Verifique a lista de cargas antes de tentar novamente.';
    return;
  }
  pedidos.unshift(inserted);
  renderRelatorioPedidos();
  renderProjecao();
  closeProjecaoPedidoModal();
});

document.getElementById('savePhaseFeeding').addEventListener('click', saveFeedPhases);
document.getElementById('calculatePhaseSimulation').addEventListener('click', renderPhaseSimulation);

document.getElementById('racaoTableBody').addEventListener('click', (event) => {
  const button = event.target.closest('.edit-racao');
  if (!button) return;
  const farm = farms.find((item) => item.name === button.dataset.name);
  if (farm) openRacaoDetalheModal(farm);
});

document.getElementById('racaoDetalheAddGalpao').addEventListener('click', () => addGalpaoRow('', '', 'racaoDetalheGalpoesList', updateRacaoDetalhe));
document.getElementById('closeRacaoDetalheModal').addEventListener('click', closeRacaoDetalheModal);
document.getElementById('cancelRacaoDetalheModal').addEventListener('click', closeRacaoDetalheModal);
document.getElementById('racaoDetalheModal').addEventListener('click', (event) => { if (event.target.id === 'racaoDetalheModal') closeRacaoDetalheModal(); });

document.getElementById('salvarRacaoDetalhe').addEventListener('click', async () => {
  const error = document.getElementById('racaoDetalheFormError');
  const farm = farms.find((item) => item.name === racaoDetalheFarmName);
  if (!farm) { error.textContent = 'Integrado não encontrado.'; return; }
  const rows = Array.from(document.querySelectorAll('#racaoDetalheGalpoesList .galpao-row')).map((row) => ({
    nome: row.querySelector('.galpao-nome').value.trim(),
    animais: Number(row.querySelector('.galpao-animais').value)
  }));
  if (!rows.length) { error.textContent = 'Informe os animais alojados.'; return; }
  if (rows.some((row) => !Number.isFinite(row.animais) || row.animais < 0)) { error.textContent = 'Informe um número válido de animais em cada galpão.'; return; }
  const animals = rows.reduce((total, row) => total + row.animais, 0);
  const namedRows = rows.filter((row) => row.nome && !isTpLabel(row.nome));
  error.textContent = '';
  const { error: deleteError } = await supabaseClient.from('galpoes_racao').delete().eq('integrado_nome', farm.name);
  if (deleteError) { error.textContent = `Não foi possível salvar os galpões. Detalhes: ${deleteError.message}`; return; }
  const { data: inserted, error: insertError } = namedRows.length
    ? await supabaseClient.from('galpoes_racao').insert(namedRows.map((row) => ({ integrado_nome: farm.name, nome_galpao: row.nome, animais_alojados: row.animais }))).select()
    : { data: [], error: null };
  if (insertError) { error.textContent = `Não foi possível salvar os galpões. Detalhes: ${insertError.message}`; return; }
  galpoes = galpoes.filter((galpao) => galpao.integrado_nome !== farm.name).concat(inserted || []);
  const { error: updateError } = await supabaseClient.from('integrados').update({ animais_alojados: animals }).eq('nome', farm.name);
  if (updateError) { error.textContent = 'Não foi possível salvar o total do lote.'; return; }
  farm.animals = animals;
  renderRacaoTable();
  renderProjecaoOptions();
  closeRacaoDetalheModal();
});

document.getElementById('cadastroIntegrado').addEventListener('change', (event) => {
  const farm = findFarm(event.target.value);
  if (farm) loadFarmIntoCadastro(farm);
});

document.getElementById('addGalpaoField').addEventListener('click', () => addGalpaoRow());

document.getElementById('calcularCadastro').addEventListener('click', async () => {
  const name = document.getElementById('cadastroIntegrado').value.trim();
  const error = document.getElementById('cadastroFormError');
  const farm = findFarm(name);
  if (!farm) { error.textContent = 'Integrado não encontrado. Verifique o nome digitado.'; return; }
  const rows = Array.from(document.querySelectorAll('#cadastroGalpoesList .galpao-row')).map((row) => ({
    nome: row.querySelector('.galpao-nome').value.trim(),
    animais: Number(row.querySelector('.galpao-animais').value)
  }));
  if (!rows.length) { error.textContent = 'Informe os animais alojados.'; return; }
  if (rows.some((row) => !Number.isFinite(row.animais) || row.animais < 0)) { error.textContent = 'Informe um número válido de animais em cada galpão.'; return; }
  const animals = rows.reduce((total, row) => total + row.animais, 0);
  const namedRows = rows.filter((row) => row.nome && !isTpLabel(row.nome));
  const temLoteAtivo = (farm.animals || 0) > 0
    || getGalpoesByFarm(farm.name).length > 0
    || pedidos.some((pedido) => pedido.integrado_nome === farm.name);
  if (temLoteAtivo && !window.confirm(`O integrado ${farm.name} já possui um lote ativo. Deseja substituí-lo por um novo? Os pedidos e galpões atuais serão excluídos e não ficarão salvos no histórico.`)) return;

  error.textContent = '';
  renderFeedProjection(animals);
  const { error: startLotError } = await supabaseClient.rpc('iniciar_novo_lote_racao', {
    p_integrado_nome: farm.name,
    p_animais_alojados: animals,
    p_galpoes: namedRows.map((row) => ({ nome_galpao: row.nome, animais_alojados: row.animais })),
    p_fases_racao: FEED_PHASES.map(({ label, sigla, kgPorAnimal }) => ({ label, sigla, kgPorAnimal }))
  });
  if (startLotError) { error.textContent = `Não foi possível iniciar o novo ciclo. Detalhes: ${startLotError.message}`; return; }

  galpoes = galpoes.filter((galpao) => galpao.integrado_nome !== farm.name).concat(namedRows.map((row) => ({ integrado_nome: farm.name, nome_galpao: row.nome, animais_alojados: row.animais })));
  pedidos = pedidos.filter((pedido) => pedido.integrado_nome !== farm.name);
  farm.animals = animals;
  renderRelatorioPedidos();
  renderRacaoTable();
  renderProjecaoOptions();
  renderProjecao();
});

function populateGalpaoSelect(select, farmName, selectedValue = '') {
  const farmGalpoes = getGalpoesByFarm(farmName);
  select.innerHTML = farmGalpoes.length
    ? '<option value="">Selecione o galpão</option>' + farmGalpoes.map((galpao) => `<option value="${escapeHtml(galpao.nome_galpao)}">${escapeHtml(galpao.nome_galpao)}</option>`).join('')
    : '<option value="">Sem galpão cadastrado</option>';
  select.value = selectedValue;
}

document.getElementById('projecaoPedidosPlanejadosBody').addEventListener('click', async (event) => {
  const editButton = event.target.closest('.edit-pedido');
  if (editButton) {
    const pedido = pedidos.find((item) => String(item.id) === editButton.dataset.id);
    if (pedido) openPedidoModal(pedido);
    return;
  }
  const button = event.target.closest('.delete-pedido');
  if (!button) return;
  const id = button.dataset.id;
  if (!window.confirm('Excluir este pedido?')) return;
  const { error } = await supabaseClient.from('pedidos_racao').delete().eq('id', id);
  if (error) { window.alert('Não foi possível excluir o pedido.'); return; }
  pedidos = pedidos.filter((pedido) => String(pedido.id) !== id);
  renderRelatorioPedidos();
  renderProjecao();
});

document.getElementById('closePedidoModal').addEventListener('click', closePedidoModal);
document.getElementById('cancelPedidoModal').addEventListener('click', closePedidoModal);
document.getElementById('pedidoModal').addEventListener('click', (event) => { if (event.target.id === 'pedidoModal') closePedidoModal(); });

document.getElementById('pedidoEditForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = document.getElementById('pedidoEditId').value;
  const galpao = document.getElementById('pedidoEditGalpao').value;
  const data = document.getElementById('pedidoEditData').value;
  const fase = document.getElementById('pedidoEditFase').value;
  const quantidade = Number(document.getElementById('pedidoEditQuantidade').value);
  const observacao = document.getElementById('pedidoEditObservacao').value.trim();
  const error = document.getElementById('pedidoEditFormError');
  if (!data) { error.textContent = 'Informe a data da entrega.'; return; }
  if (!Number.isFinite(quantidade) || quantidade <= 0) { error.textContent = 'Informe uma quantidade de ração válida.'; return; }
  const { error: updateError } = await supabaseClient.from('pedidos_racao').update({ galpao: galpao || null, data_entrega: data, fase, quantidade_kg: quantidade, observacao: observacao || null }).eq('id', id);
  if (updateError) { error.textContent = `Não foi possível salvar. Detalhes: ${updateError.message}`; return; }
  const pedido = pedidos.find((item) => String(item.id) === id);
  if (pedido) { pedido.galpao = galpao || null; pedido.data_entrega = data; pedido.fase = fase; pedido.quantidade_kg = quantidade; pedido.observacao = observacao || null; }
  renderRelatorioPedidos();
  renderProjecao();
  closePedidoModal();
});

['relatorioFiltroData', 'relatorioFiltroIntegrado', 'relatorioFiltroGalpao', 'relatorioFiltroCidade', 'relatorioFiltroFase', 'relatorioFiltroQuantidade', 'relatorioFiltroObservacao'].forEach((id) => {
  document.getElementById(id).addEventListener('input', renderRelatorioPedidos);
});
document.getElementById('exportRelatorioExcel').addEventListener('click', exportRelatorioExcel);

document.getElementById('newIntegrated').addEventListener('click', () => openIntegratedModal());
document.getElementById('closeModal').addEventListener('click', closeIntegratedModal);
document.getElementById('cancelModal').addEventListener('click', closeIntegratedModal);
document.getElementById('integratedModal').addEventListener('click', (event) => { if (event.target.id === 'integratedModal') closeIntegratedModal(); });

document.getElementById('integratedForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const originalName = document.getElementById('integratedId').value;
  const name = document.getElementById('integratedName').value.trim();
  const city = document.getElementById('integratedCity').value.trim();
  const coords = [Number(document.getElementById('integratedLatitude').value), Number(document.getElementById('integratedLongitude').value)];
  const error = document.getElementById('integratedFormError');
  const duplicate = farms.some((farm) => normalizeText(farm.name) === normalizeText(name) && farm.name !== originalName);
  if (!name || !city || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1]) || coords[0] < -34 || coords[0] > -25 || coords[1] < -58 || coords[1] > -48) {
    error.textContent = 'Preencha todos os campos e informe coordenadas válidas.';
    return;
  }
  if (duplicate) { error.textContent = 'Já existe um integrado com este nome.'; return; }
  if (originalName) {
    const { error: updateError } = await supabaseClient.from('integrados').update({ nome: name, cidade: city, latitude: coords[0], longitude: coords[1] }).eq('nome', originalName);
    if (updateError) { error.textContent = 'Não foi possível atualizar o integrado.'; return; }
    const index = farms.findIndex((farm) => farm.name === originalName);
    if (index >= 0) farms[index] = { ...farms[index], name, city, coords };
  } else {
    const { error: insertError } = await supabaseClient.from('integrados').insert({ nome: name, cidade: city, latitude: coords[0], longitude: coords[1] });
    if (insertError) { error.textContent = 'Não foi possível salvar o integrado.'; return; }
    farms.push({ name, city, coords, animals: 0, phase: '' });
  }
  scheduleFarmRefresh();
  renderMapSelection();
  closeIntegratedModal();
});

document.getElementById('integratedTableBody').addEventListener('click', async (event) => {
  const button = event.target.closest('.table-action');
  if (!button) return;
  const farm = farms.find((item) => item.name === button.dataset.name);
  if (!farm) return;
  if (button.classList.contains('edit-integrated')) openIntegratedModal(farm);
  if (button.classList.contains('delete-integrated') && window.confirm(`Excluir o integrado ${farm.name}?`)) {
    const { error } = await supabaseClient.from('integrados').delete().eq('nome', farm.name);
    if (error) { window.alert('Não foi possível excluir o integrado.'); return; }
    farms = farms.filter((item) => item.name !== farm.name);
    selected.splice(0, selected.length, ...selected.filter((item) => item.name !== farm.name));
    scheduleFarmRefresh();
    renderSelected();
    renderMapSelection();
  }
});

function findFarm(value) {
  const normalized = normalizeText(value);
  if (!normalized) return undefined;
  return farms.find((farm) => normalizeText(`${farm.name} · ${farm.city}`) === normalized)
    || farms.find((farm) => normalizeText(farm.name) === normalized)
    || farms.find((farm) => normalizeText(farm.name).startsWith(normalized))
    || farms.find((farm) => normalizeText(farm.name).includes(normalized));
}

function syncMapHeightWithMeasurement() {
  const mapPanel = document.getElementById('mapa');
  const measurementPanel = document.querySelector('.manual-distance-panel');
  if (!mapPanel || !measurementPanel) return;
  mapPanel.style.height = `${Math.round(measurementPanel.offsetHeight * 1.5)}px`;
  if (map) requestAnimationFrame(() => map.invalidateSize());
}

syncMapHeightWithMeasurement();
window.addEventListener('resize', syncMapHeightWithMeasurement);
if (window.ResizeObserver) new ResizeObserver(syncMapHeightWithMeasurement).observe(document.querySelector('.manual-distance-panel'));

function updateAuthInterface(session) {
  managementAuthenticated = Boolean(session);
  document.getElementById('authGate').hidden = managementAuthenticated;
  document.getElementById('authUserLabel').textContent = session?.user?.email || 'Sessão protegida';
  document.getElementById('logoutButton').hidden = !managementAuthenticated;
}

function showAuthForm(formId) {
  ['loginForm', 'recoveryRequestForm', 'newPasswordForm'].forEach((id) => {
    document.getElementById(id).hidden = id !== formId;
  });
  document.getElementById('authSubtitle').textContent = 'Entre com seu e-mail e senha para acessar a aplicação.';
  document.getElementById('authGate').hidden = false;
}

function loadLoginEmailHistory() {
  const options = document.getElementById('loginEmailHistory');
  const visibleOptions = document.getElementById('loginEmailOptions');
  try {
    const emails = JSON.parse(localStorage.getItem(LOGIN_EMAILS_STORAGE_KEY) || '[]');
    options.innerHTML = emails.map((email) => `<option value="${escapeHtml(email)}"></option>`).join('');
    visibleOptions.innerHTML = emails.map((email) => `<button class="login-email-option" type="button" data-email="${escapeHtml(email)}">${escapeHtml(email)}</button>`).join('');
    visibleOptions.hidden = emails.length === 0;
    if (emails[0]) document.getElementById('loginEmail').value = emails[0];
  } catch (error) {
    console.warn('Não foi possível carregar o histórico de e-mails:', error);
  }
}

function saveLoginEmail(email) {
  try {
    const emails = JSON.parse(localStorage.getItem(LOGIN_EMAILS_STORAGE_KEY) || '[]').filter((value) => value !== email);
    localStorage.setItem(LOGIN_EMAILS_STORAGE_KEY, JSON.stringify([email, ...emails].slice(0, 3)));
    loadLoginEmailHistory();
  } catch (error) {
    console.warn('Não foi possível salvar o e-mail para autocomplete:', error);
  }
}

document.getElementById('loginEmailOptions').addEventListener('click', (event) => {
  const option = event.target.closest('.login-email-option');
  if (option) document.getElementById('loginEmail').value = option.dataset.email;
});

document.getElementById('toggleLoginPassword').addEventListener('click', (event) => {
  const button = event.currentTarget;
  const password = document.getElementById('loginPassword');
  const isVisible = password.type === 'password';
  password.type = isVisible ? 'text' : 'password';
  button.classList.toggle('is-visible', isVisible);
  button.setAttribute('aria-pressed', String(isVisible));
  button.setAttribute('aria-label', isVisible ? 'Ocultar senha' : 'Mostrar senha');
});

async function loadAuthenticatedData() {
  if (!managementAuthenticated) return false;
  if (authenticatedDataLoaded) return true;
  if (authenticatedDataPromise) return authenticatedDataPromise;

  authenticatedDataPromise = (async () => {
    try {
      await Promise.all([loadFarms(), loadGalpoes(), loadPedidos()]);
      renderProjecaoOptions();
      renderProjecaoGalpaoOptions();
      renderProjecao();
      renderProjecaoData();
      renderRelatorioPedidos();
      authenticatedDataLoaded = true;
      return true;
    } catch (error) {
      document.querySelector('.draft-badge').textContent = 'Erro ao carregar dados';
      const detail = error?.message ? ` Detalhes: ${error.message}` : '';
      document.querySelector('.subtitle').textContent = `Não foi possível carregar os dados de gestão do Supabase.${detail}`;
      console.error(error);
      return false;
    } finally {
      authenticatedDataPromise = null;
    }
  })();
  return authenticatedDataPromise;
}

document.getElementById('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = document.getElementById('loginButton');
  const error = document.getElementById('loginFormError');
  button.disabled = true;
  error.textContent = '';
  if (!supabaseClient) {
    error.textContent = 'Configuração do Supabase não carregada.';
    button.disabled = false;
    return;
  }
  const email = document.getElementById('loginEmail').value.trim();
  const { data: signInData, error: signInError } = await supabaseClient.auth.signInWithPassword({
    email,
    password: document.getElementById('loginPassword').value,
  });
  if (signInError) {
    error.textContent = 'E-mail ou senha inválidos.';
  } else {
    saveLoginEmail(email);
    updateAuthInterface(signInData.session);
    if (await loadAuthenticatedData()) {
      const view = pendingManagementView || 'rota';
      pendingManagementView = '';
      document.getElementById('authGate').hidden = true;
      showView(view);
    } else {
      error.textContent = 'Acesso autenticado, mas não foi possível carregar os dados de gestão. Tente novamente.';
    }
  }
  button.disabled = false;
});

document.getElementById('forgotPasswordButton').addEventListener('click', () => {
  const email = document.getElementById('loginEmail').value.trim();
  document.getElementById('recoveryEmail').value = email;
  document.getElementById('recoveryFormError').textContent = '';
  showAuthForm('recoveryRequestForm');
});

document.getElementById('backToLoginButton').addEventListener('click', () => {
  document.getElementById('loginFormError').textContent = '';
  showAuthForm('loginForm');
});

document.getElementById('recoveryRequestForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = document.getElementById('recoveryButton');
  const error = document.getElementById('recoveryFormError');
  const email = document.getElementById('recoveryEmail').value.trim();
  button.disabled = true;
  error.textContent = '';
  const { error: resetError } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: window.location.href.split('#')[0] });
  if (resetError) error.textContent = 'Não foi possível enviar o link de recuperação.';
  else error.textContent = 'Link enviado. Verifique seu e-mail, inclusive a pasta de spam.';
  button.disabled = false;
});

document.getElementById('newPasswordForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = document.getElementById('newPasswordFormError');
  const password = document.getElementById('newPassword').value;
  const confirmation = document.getElementById('newPasswordConfirmation').value;
  if (password.length < 8) { error.textContent = 'A nova senha deve ter pelo menos 8 caracteres.'; return; }
  if (password !== confirmation) { error.textContent = 'As senhas não conferem.'; return; }
  const { error: updateError } = await supabaseClient.auth.updateUser({ password });
  if (updateError) { error.textContent = 'Não foi possível atualizar a senha.'; return; }
  window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
  showAuthForm('loginForm');
  document.getElementById('loginFormError').textContent = 'Senha atualizada. Entre com a nova senha.';
  await supabaseClient.auth.signOut();
});

document.getElementById('logoutButton').addEventListener('click', async () => {
  if (!supabaseClient) return;
  const button = document.getElementById('logoutButton');
  button.disabled = true;
  await supabaseClient.auth.signOut();
  window.location.reload();
});

async function initializeAuth() {
  if (!supabaseClient) {
    document.querySelector('.draft-badge').textContent = 'Configuração indisponível';
    document.querySelector('.subtitle').textContent = 'Não foi possível verificar sua autenticação.';
    return;
  }
  // Exige senha a cada acesso, exceto no retorno do link de recuperação de senha.
  const isRecovery = /type=recovery/.test(window.location.hash);
  if (!isRecovery) await supabaseClient.auth.signOut({ scope: 'local' });
  const { data, error } = await supabaseClient.auth.getSession();
  if (error) {
    document.querySelector('.draft-badge').textContent = 'Erro ao verificar acesso';
    document.querySelector('.subtitle').textContent = 'Não foi possível verificar o acesso à aplicação.';
    return;
  }
  loadLoginEmailHistory();
  updateAuthInterface(data.session);
  if (isRecovery) showAuthForm('newPasswordForm');
  if (data.session && !isRecovery) loadAuthenticatedData();
  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      showAuthForm('newPasswordForm');
      return;
    }
    updateAuthInterface(session);
    if (session) {
      setTimeout(async () => {
        if (await loadAuthenticatedData() && pendingManagementView) {
          const view = pendingManagementView;
          pendingManagementView = '';
          document.getElementById('authGate').hidden = true;
          showView(view);
        }
      }, 0);
    } else {
      authenticatedDataLoaded = false;
      authenticatedDataPromise = null;
      showView('rota');
    }
  });
}

initializeAuth();

function routeCoordinates(points) {
  return points.map(([latitude, longitude]) => `${longitude},${latitude}`).join(';');
}

async function fetchRouteData(points, includeAlternatives = false) {
  const coordinates = routeCoordinates(points);
  const urls = [
    `/api/route?coordinates=${encodeURIComponent(coordinates)}&alternatives=${includeAlternatives}`,
    `https://router.project-osrm.org/route/v1/driving/${coordinates}?overview=full&geometries=geojson&alternatives=${includeAlternatives}`
  ];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    let lastError;
    for (const url of urls) {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(`Falha no roteador: ${response.status}`);
        const data = await response.json();
        return data.routes || [];
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  } finally {
    clearTimeout(timeout);
  }
}

function createRoutePolyline(geometry, className, color, weight, opacity, dashArray) {
  return L.polyline(geometry, { className, color, weight, opacity, dashArray }).addTo(routeLayer);
}

async function drawRoute(points, className) {
  try {
    const routes = await fetchRouteData(points, false);
    if (!routes.length) throw new Error('Nenhuma rota recebida');
    const route = routes[0];
    const geometry = route.geometry.coordinates.map(([longitude, latitude]) => [latitude, longitude]);
    return {
      layer: createRoutePolyline(geometry, className, '#2475b9', className === 'route-combined' ? 5 : 3, className === 'route-combined' ? .95 : .58, className === 'route-combined' ? null : '8 8'),
      geometry,
      distance: route.distance,
      duration: route.duration,
      usedFallback: false
    };
  } catch (error) {
    console.error('Erro ao consultar o roteador OSRM, exibindo linha reta como aproximação:', error);
    return {
      layer: createRoutePolyline(points, className, '#2475b9', className === 'route-combined' ? 5 : 3, className === 'route-combined' ? .95 : .58, className === 'route-combined' ? null : '8 8'),
      geometry: points,
      distance: null,
      duration: null,
      usedFallback: true
    };
  }
}

async function drawAlternativeRoute(points, className = 'route-alternative') {
  try {
    const routes = await fetchRouteData(points, true);
    if (!routes || routes.length < 2) return null;
    const alternative = routes[1];
    const geometry = alternative.geometry.coordinates.map(([longitude, latitude]) => [latitude, longitude]);
    return {
      layer: createRoutePolyline(geometry, className, '#d64545', 4, 0.9, '8 8'),
      distance: alternative.distance,
      duration: alternative.duration
    };
  } catch (error) {
    console.error('Erro ao consultar rota alternativa no OSRM:', error);
    return null;
  }
}

function formatDistance(meters) {
  return meters === null ? '—' : `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

function formatDuration(seconds) {
  if (seconds === null) return '—';
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}min` : `${minutes} min`;
}

function haversineDistanceKm(firstPoint, secondPoint) {
  const [lat1, lon1] = firstPoint;
  const [lat2, lon2] = secondPoint;
  const earthRadius = 6371;
  const toRadians = (degree) => degree * (Math.PI / 180);
  const deltaLat = toRadians(lat2 - lat1);
  const deltaLon = toRadians(lon2 - lon1);
  const latitude1 = toRadians(lat1);
  const latitude2 = toRadians(lat2);
  const a = Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2)
    + Math.sin(deltaLon / 2) * Math.sin(deltaLon / 2) * Math.cos(latitude1) * Math.cos(latitude2);
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingBetween(start, end) {
  const [startLat, startLng] = start.map((coordinate) => coordinate * Math.PI / 180);
  const [endLat, endLng] = end.map((coordinate) => coordinate * Math.PI / 180);
  const deltaLng = endLng - startLng;
  const y = Math.sin(deltaLng) * Math.cos(endLat);
  const x = Math.cos(startLat) * Math.sin(endLat) - Math.sin(startLat) * Math.cos(endLat) * Math.cos(deltaLng);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function isInRouteDirection(point, start, end) {
  const routeDistance = haversineDistanceKm(start, end);
  const pointDistance = haversineDistanceKm(start, point);
  const directionDifference = Math.abs(((bearingBetween(start, point) - bearingBetween(start, end) + 540) % 360) - 180);
  return pointDistance <= routeDistance && directionDifference <= 30;
}

function distanceToSegmentMeters(point, start, end) {
  const latitudeScale = 111320;
  const longitudeScale = latitudeScale * Math.cos(point[0] * Math.PI / 180);
  const pointX = point[1] * longitudeScale;
  const pointY = point[0] * latitudeScale;
  const startX = start[1] * longitudeScale;
  const startY = start[0] * latitudeScale;
  const endX = end[1] * longitudeScale;
  const endY = end[0] * latitudeScale;
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const lengthSquared = deltaX ** 2 + deltaY ** 2;
  const ratio = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((pointX - startX) * deltaX + (pointY - startY) * deltaY) / lengthSquared));
  return Math.hypot(pointX - (startX + ratio * deltaX), pointY - (startY + ratio * deltaY));
}

function distanceToRouteMeters(point, geometry) {
  let shortestDistance = Infinity;
  for (let index = 0; index < geometry.length - 1; index += 1) {
    shortestDistance = Math.min(shortestDistance, distanceToSegmentMeters(point, geometry[index], geometry[index + 1]));
  }
  return shortestDistance;
}

function getManualPointValue(pointKey) {
  const lat = Number(document.getElementById(`manualPoint${pointKey}Lat`)?.value);
  const lng = Number(document.getElementById(`manualPoint${pointKey}Lng`)?.value);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return [lat, lng];
}

function getNextManualPointKey() {
  return getManualPointValue(1) ? 2 : 1;
}

async function renderManualDistance() {
  const point1 = getManualPointValue(1);
  const point2 = getManualPointValue(2);
  const output = document.getElementById('manualDistanceValue');
  manualPointLayer.clearLayers();

  if (point1) {
    const point1Marker = L.marker(point1, { title: 'Ponto 1' }).addTo(manualPointLayer);
    point1Marker.bindTooltip('Ponto 1', { permanent: true });
  }
  if (point2) {
    const point2Marker = L.marker(point2, { title: 'Ponto 2' }).addTo(manualPointLayer);
    point2Marker.bindTooltip('Ponto 2', { permanent: true });
  }

  if (point1 && point2) {
    try {
      const routes = await fetchRouteData([point1, point2], false);
      if (routes.length) {
        const route = routes[0];
        const geometry = route.geometry.coordinates.map(([longitude, latitude]) => [latitude, longitude]);
        const routeLine = L.polyline(geometry, { color: '#2fbf71', weight: 4, opacity: 0.9, dashArray: '6 8' }).addTo(manualPointLayer);
        routeLine.bindTooltip(`${(route.distance / 1000).toFixed(1)} km`, { permanent: false, direction: 'top' });
        output.textContent = (route.distance / 1000).toFixed(1);
        return;
      }
    } catch (error) {
      console.error('Erro ao calcular distância da rota manual:', error);
    }

    const fallbackDistance = haversineDistanceKm(point1, point2);
    output.textContent = fallbackDistance.toFixed(1);
    L.polyline([point1, point2], { color: '#2fbf71', weight: 4, opacity: 0.9, dashArray: '6 8' }).addTo(manualPointLayer);
    return;
  }

  output.textContent = '—';
}

function setManualPointFromMap(pointKey, latlng) {
  const latInput = document.getElementById(`manualPoint${pointKey}Lat`);
  const lngInput = document.getElementById(`manualPoint${pointKey}Lng`);
  if (!latInput || !lngInput) return;
  latInput.value = latlng.lat.toFixed(6);
  lngInput.value = latlng.lng.toFixed(6);
  renderManualDistance();
}

function renderSuggestions(stops, routeGeometry) {
  const selectedNames = new Set(stops.slice(1).map((stop) => normalizeText(stop.name)));
  const segments = stops.slice(0, -1).map((stop, index) => [stop.coords, stops[index + 1].coords]);
  const suggestions = farms.filter((farm) => !selectedNames.has(normalizeText(farm.name)) && segments.some(([start, end]) => isInRouteDirection(farm.coords, start, end))).map((farm) => ({ farm, distance: distanceToRouteMeters(farm.coords, routeGeometry) })).filter(({ distance }) => distance <= 5000).sort((first, second) => first.distance - second.distance).slice(0, 8);
  const card = document.getElementById('suggestionsCard');
  const list = document.getElementById('suggestionsList');
  possibilityLayer.clearLayers();
  suggestions.forEach(({ farm }) => {
    L.marker(farm.coords, { icon: possibilityIcon, zIndexOffset: 900 }).addTo(possibilityLayer).bindTooltip(`Possibilidade · ${escapeHtml(farm.name)} · ${escapeHtml(farm.city)}`, { direction: 'top', offset: [0, -14], className: 'selection-label' });
  });
  card.hidden = false;
  document.getElementById('suggestionsCount').textContent = `${suggestions.length} opção${suggestions.length === 1 ? '' : 'ões'}`;
  const nextLabel = getIntegratedLetter(selected.length + 1);
  list.innerHTML = suggestions.length ? suggestions.map(({ farm, distance }) => `<div class="suggestion-item"><div class="suggestion-info"><strong>${escapeHtml(farm.name)}</strong><span>${escapeHtml(farm.city)} · ${formatDistance(distance)} da rota</span></div><button class="suggestion-add" type="button" data-farm-name="${escapeHtml(farm.name)}">Adicionar ${nextLabel}</button></div>`).join('') : '<div class="empty-results">Nenhum integrado encontrado em até 5 km da rota.</div>';
}

function renderRouteDetails(stops, legs, direct, combined) {
  const metricGrid = document.getElementById('metricGrid');
  const details = document.getElementById('routeDetails');
  const integratedDistance = legs.slice(1).reduce((total, leg) => total + (leg.distance || 0), 0);
  metricGrid.innerHTML = `<article class="metric-card"><span class="metric-label">Rota direta até A</span><strong>${formatDistance(direct.distance)}</strong><span class="metric-note">Fábrica → ${escapeHtml(stops[stops.length - 1].name)}</span></article><article class="metric-card"><span class="metric-label">Tempo até A</span><strong>${formatDuration(direct.duration)}</strong><span class="metric-note">Sem paradas intermediárias</span></article><article class="metric-card"><span class="metric-label">Distância entre integrados</span><strong>${formatDistance(integratedDistance)}</strong><span class="metric-note">Soma dos trechos entre integrados</span></article>`;
  const rows = legs.map((leg) => `<tr><td><span class="route-role ${leg.fromRole}">${leg.fromRole === 'origin' ? 'F' : leg.from.label}</span>${escapeHtml(leg.from.name)}</td><td><span class="route-role ${leg.toRole}">${leg.to.label}</span>${escapeHtml(leg.to.name)}</td><td>${formatDistance(leg.distance)}</td><td>${formatDuration(leg.duration)}</td><td class="detour-value">${leg.toRole === 'candidate' ? `Distância entre pontos: ${formatDistance(leg.distance)}` : 'Destino final em A'}</td></tr>`).join('');
  details.innerHTML = `<table><thead><tr><th>Origem</th><th>Destino</th><th>Distância entre pontos</th><th>Tempo de viagem</th><th>Observação</th></tr></thead><tbody>${rows}</tbody></table>`;
  document.getElementById('analysisStatus').textContent = `${stops.length - 1} trecho${stops.length === 2 ? '' : 's'} calculado${stops.length === 2 ? '' : 's'}`;
}

document.getElementById('factoryButton').addEventListener('click', () => {
  if (map) map.flyTo(origin, 11, { duration: .7 });
});

document.getElementById('openInGoogleMaps').addEventListener('click', () => {
  const primaryFarm = findFarm(primaryInput.value);
  if (!primaryFarm) { window.alert('Selecione o integrado principal antes de abrir no Google Maps.'); return; }
  const points = [origin, ...selected.map((farm) => farm.coords), primaryFarm.coords];
  window.open(googleMapsDirectionsUrl(points), '_blank', 'noopener');
});

document.getElementById('suggestionsList').addEventListener('click', (event) => {
  const button = event.target.closest('.suggestion-add');
  if (!button) return;
  const farm = farms.find((item) => item.name === button.dataset.farmName);
  if (!farm || selected.some((item) => item.name === farm.name)) return;
  selected.push(farm);
  renderSelected();
  renderMapSelection();
  document.querySelectorAll('.suggestion-add:not(:disabled)').forEach((suggestionButton) => {
    suggestionButton.textContent = `Adicionar ${getIntegratedLetter(selected.length + 1)}`;
  });
  button.textContent = 'Adicionado';
  button.disabled = true;
});

function renderSelected() {
  selectedList.innerHTML = selected.map((farm, index) => `<span class="selected-tag"><strong>${getIntegratedLetter(index + 1)}</strong>${escapeHtml(farm.name)}<button type="button" data-index="${index}" aria-label="Remover ${escapeHtml(farm.name)}">×</button></span>`).join('');
  candidateCount.textContent = `${selected.length} selecionado${selected.length === 1 ? '' : 's'}`;
  document.querySelectorAll('.candidate-input').forEach((input, index) => {
    const icon = input.closest('.candidate-entry').querySelector('.candidate-icon');
    icon.textContent = getIntegratedLetter(selected.length + index + 1);
  });
  selectedList.querySelectorAll('button').forEach((button) => {
    button.addEventListener('click', () => { selected.splice(Number(button.dataset.index), 1); renderSelected(); renderMapSelection(); });
  });
}

function addCandidateFromInput(input) {
  if (!farmsLoaded) return false;
  const farm = findFarm(input.value);
  if (!farm || selected.some((item) => item.name === farm.name) || farm.name === findFarm(primaryInput.value)?.name) return false;
  selected.push(farm);
  input.value = '';
  renderSelected();
  renderMapSelection();
  return true;
}

document.getElementById('candidateFields').addEventListener('click', (event) => {
  const button = event.target.closest('.add-candidate');
  if (!button) return;
  const input = button.parentElement.querySelector('.candidate-input');
  addCandidateFromInput(input);
});

primaryInput.addEventListener('input', renderMapSelection);

document.getElementById('addSearchField').addEventListener('click', () => {
  const field = document.createElement('div');
  field.className = 'candidate-entry';
  field.innerHTML = '<div class="select-wrap autocomplete-wrap"><span class="field-icon candidate-icon">B</span><input class="candidate-input" list="farmOptions" autocomplete="off" placeholder="Digite outro integrado"></div><button class="add-button add-candidate" type="button" title="Adicionar integrado" aria-label="Adicionar integrado">+</button>';
  document.getElementById('candidateFields').appendChild(field);
  renderSelected();
  field.querySelector('input').focus();
});

document.querySelectorAll('.set-manual-point').forEach((button) => {
  button.addEventListener('click', () => {
    manualPointSelection = Number(button.dataset.point);
    button.textContent = `Clique no mapa · Ponto ${manualPointSelection}`;
    button.classList.add('is-active');
    setTimeout(() => {
      button.textContent = 'Definir no mapa';
      button.classList.remove('is-active');
    }, 1500);
  });
});

document.querySelectorAll('#manualPoint1Lat, #manualPoint1Lng, #manualPoint2Lat, #manualPoint2Lng').forEach((input) => {
  input.addEventListener('input', () => {
    renderManualDistance();
  });
});

document.getElementById('clearManualPoints').addEventListener('click', () => {
  document.getElementById('manualPoint1Lat').value = '';
  document.getElementById('manualPoint1Lng').value = '';
  document.getElementById('manualPoint2Lat').value = '';
  document.getElementById('manualPoint2Lng').value = '';
  manualPointSelection = null;
  renderManualDistance();
});

if (map) {
  map.on('click', (event) => {
    const targetKey = manualPointSelection || getNextManualPointKey();
    setManualPointFromMap(targetKey, event.latlng);
    renderManualDistance();
    manualPointSelection = null;
  });
}

document.getElementById('clearRoute').addEventListener('click', () => {
  selected.length = 0;
  primaryInput.value = '';
  document.querySelectorAll('.candidate-input').forEach((input) => { input.value = ''; });
  document.querySelectorAll('#candidateFields .candidate-entry:not(:first-child)').forEach((field) => field.remove());
  routeLayer.clearLayers();
  selectionLayer.clearLayers();
  possibilityLayer.clearLayers();
  previewLayer.clearLayers();
  document.getElementById('suggestionsCard').hidden = true;
  document.getElementById('suggestionsList').innerHTML = '';
  renderSelected();
});

document.getElementById('analyzeRoute').addEventListener('click', async () => {
  if (routeAnalysisInProgress) return;
  document.querySelectorAll('.candidate-input').forEach((input) => addCandidateFromInput(input));
  const primaryFarm = findFarm(primaryInput.value);
  const button = document.getElementById('analyzeRoute');
  if (!farmsLoaded) {
    button.innerHTML = '<span>!</span> Carregando integrados';
    setTimeout(() => { button.innerHTML = '<span>✦</span> Analisar combinação'; }, 2200);
    return;
  }
  if (!primaryFarm) {
    button.innerHTML = '<span>!</span> Selecione o integrado principal';
    setTimeout(() => { button.innerHTML = '<span>✦</span> Analisar combinação'; }, 2200);
    return;
  }
  routeAnalysisInProgress = true;
  button.disabled = true;
  routeLayer.clearLayers();
  const selectedCandidates = selected.length > 0 ? selected : [];
  const primaryPath = [origin, primaryFarm.coords];
  const alternatePath = selectedCandidates.length > 0
    ? [origin, ...selectedCandidates.map((farm) => farm.coords), primaryFarm.coords]
    : null;
  try {
    const directResult = await drawRoute(primaryPath, alternatePath ? 'route-primary' : 'route-combined');
    const combinedResult = alternatePath ? await drawRoute(alternatePath, 'route-combined') : directResult;
    const alternativeResult = await drawAlternativeRoute(alternatePath || primaryPath, 'route-alternative');
    const stops = [{ name: 'Fábrica de ração', coords: origin, role: 'origin' }, ...selectedCandidates.map((farm, index) => ({ ...farm, role: 'candidate', label: getIntegratedLetter(index + 1) })), { ...primaryFarm, role: 'primary', label: 'A' }];
    renderRoutePoints(primaryFarm, selectedCandidates);
    const legs = [];
    for (let index = 0; index < stops.length - 1; index += 1) {
      const result = await drawRoute([stops[index].coords, stops[index + 1].coords], 'route-hidden');
      result.layer.remove();
      legs.push({ from: stops[index], to: stops[index + 1], fromRole: stops[index].role, toRole: stops[index + 1].role, distance: result.distance, duration: result.duration, usedFallback: result.usedFallback });
    }
    renderRouteDetails(stops, legs, directResult, combinedResult);
    const analysisStatus = document.getElementById('analysisStatus');
    const hadFallback = directResult.usedFallback || combinedResult.usedFallback || legs.some((leg) => leg.usedFallback);
    analysisStatus.classList.toggle('status-warning', hadFallback);
    if (hadFallback) {
      analysisStatus.textContent = 'Serviço de rotas indisponível: exibindo linha reta e sem km/tempo';
    }
    renderSuggestions(stops, combinedResult.geometry);
    if (alternativeResult) alternativeResult.layer.bringToFront();
    const routePoints = alternatePath || primaryPath;
    if (map) map.fitBounds(L.latLngBounds(routePoints), { padding: [55, 55] });
    button.innerHTML = `<span>✓</span> ${alternatePath ? '2 rotas exibidas' : 'Rota exibida'}`;
    setTimeout(() => { button.innerHTML = '<span>✦</span> Analisar combinação'; }, 2200);
  } finally {
    routeAnalysisInProgress = false;
    button.disabled = false;
  }
});
