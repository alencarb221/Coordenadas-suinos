(function (root, factory) {
  const curve = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = curve;
  else root.CurvaArracoamento = curve;
}(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // Consumo diário em kg/cabeça, dias 7 a 105 da tabela de 04/04/2025.
  const consumption = [
    1.390, 1.410, 1.440, 1.460, 1.490, 1.510, 1.540, 1.560, 1.590, 1.610,
    1.640, 1.660, 1.690, 1.710, 1.740, 1.760, 1.780, 1.800, 1.820, 1.840,
    1.860, 1.870, 1.890, 1.910, 1.930, 1.940, 1.960, 1.980, 2.000, 2.010,
    2.020, 2.040, 2.060, 2.090, 2.110, 2.130, 2.150, 2.170, 2.190, 2.210,
    2.230, 2.260, 2.280, 2.300, 2.320, 2.340, 2.360, 2.380, 2.400, 2.420,
    2.450, 2.470, 2.490, 2.510, 2.530, 2.550, 2.570, 2.600, 2.620, 2.640,
    2.660, 2.680, 2.700, 2.720, 2.750, 2.770, 2.790, 2.800, 2.810, 2.830,
    2.840, 2.860, 2.880, 2.900, 2.910, 2.930, 2.940, 2.960, 2.970, 2.990,
    3.000, 3.000, 3.010, 3.020, 3.030, 3.040, 3.050, 3.060, 3.070, 3.070,
    3.080, 3.080, 3.090, 3.090, 3.090, 3.100, 3.100, 3.100, 3.100
  ];
  const phases = [
    { name: 'RSCA', start: 7, end: 16 },
    { name: 'RSC-1', start: 17, end: 40 },
    { name: 'RSC-2', start: 41, end: 52 },
    { name: 'RSC-3', start: 53, end: 71 },
    { name: 'RST-2', start: 72, end: 83 },
    { name: 'RST-3', start: 84, end: 105 }
  ];
  const dayMs = 86400000;

  function parseDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Data inválida.');
    const time = Date.parse(`${value}T00:00:00Z`);
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) throw new Error('Data inválida.');
    return time;
  }

  function dateForDay(startDate, day) {
    return new Date(parseDate(startDate) + (day - 7) * dayMs).toISOString().slice(0, 10);
  }

  function project(startDate, referenceDate, animals) {
    if (!Number.isSafeInteger(animals) || animals < 0) throw new Error('Quantidade de animais inválida.');
    const day = 7 + (parseDate(referenceDate) - parseDate(startDate)) / dayMs;
    const rows = consumption.map((kg, index) => {
      const age = index + 7;
      return {
        day: age,
        date: dateForDay(startDate, age),
        phase: phases.find((phase) => age >= phase.start && age <= phase.end).name,
        perAnimal: kg,
        total: kg * animals
      };
    });
    const current = rows.find((row) => row.day === day) || null;
    return {
      day,
      current,
      status: day < 7 ? 'future' : day > 105 ? 'finished' : 'active',
      accumulated: rows.filter((row) => row.day <= day).reduce((sum, row) => sum + row.total, 0),
      rows,
      phases: phases.map((phase) => ({
        ...phase,
        startDate: dateForDay(startDate, phase.start),
        endDate: dateForDay(startDate, phase.end),
        total: rows.filter((row) => row.phase === phase.name).reduce((sum, row) => sum + row.total, 0)
      }))
    };
  }

  function estimateLoad(date, phaseName, quantityKg, animals) {
    const phase = phases.find((item) => item.name === phaseName);
    if (!phase) return { error: 'Fase sem curva de consumo.' };
    if (!Number.isSafeInteger(animals) || animals <= 0) return { error: 'Cadastre o total de animais.' };
    if (!Number.isFinite(quantityKg) || quantityKg <= 0) return { error: 'Quantidade de ração inválida.' };
    let deliveryTime;
    try {
      deliveryTime = parseDate(date);
    } catch (error) {
      return { error: 'Data de entrega inválida.' };
    }
    const values = consumption.slice(phase.start - 7, phase.end - 6);
    const dailyPerAnimal = values.reduce((sum, value) => sum + Math.round(value * 1000), 0) / (values.length * 1000);
    const daily = dailyPerAnimal * animals;
    const days = quantityKg / daily;
    const nextTime = deliveryTime + Math.floor(days) * dayMs;
    if (!Number.isFinite(days) || !Number.isFinite(nextTime) || nextTime > Date.parse('9999-12-31T00:00:00Z') || !Number.isFinite(new Date(nextTime).getTime())) {
      return { error: 'Não foi possível calcular a data de reposição.' };
    }
    return { dailyPerAnimal, daily, days, nextDate: new Date(nextTime).toISOString().slice(0, 10) };
  }

  function scheduleSuggestedLoads(orders, loads, animals) {
    const dates = loads.map(() => null);
    if (!loads.length) return { dates, error: '' };
    if (!orders.length) return { dates, error: 'Cadastre uma carga programada para iniciar a previsão.' };
    const sorted = orders.slice();
    try {
      sorted.forEach((order) => parseDate(order.data_entrega));
    } catch (error) {
      return { dates, error: 'Há uma carga programada com data inválida.' };
    }
    sorted.sort((a, b) => b.data_entrega.localeCompare(a.data_entrega));
    if (sorted.length > 1 && sorted[0].data_entrega === sorted[1].data_entrega) {
      return { dates, error: 'Há mais de uma carga na data programada mais recente; não é possível determinar qual inicia a previsão.' };
    }
    let previous = {
      date: sorted[0].data_entrega,
      phase: sorted[0].fase,
      quantity: Number(sorted[0].quantidade_kg)
    };
    for (let index = 0; index < loads.length; index += 1) {
      const estimate = estimateLoad(previous.date, previous.phase, previous.quantity, animals);
      if (estimate.error) return { dates, error: estimate.error };
      dates[index] = estimate.nextDate;
      previous = { date: estimate.nextDate, phase: loads[index].fase, quantity: loads[index].quantidade };
    }
    return { dates, error: '' };
  }

  function phaseProjection(phases, animals, orders) {
    return phases.map((phase) => {
      const total = animals * phase.kgPorAnimal;
      const programado = orders.filter((order) => order.fase === phase.sigla)
        .reduce((sum, order) => sum + Number(order.quantidade_kg), 0);
      return { ...phase, total, programado, falta: Math.max(0, total - programado) };
    });
  }

  function orderAnimals(order, farmAnimals, barns) {
    if (!barns.length && !order.galpao) {
      const animals = Number(farmAnimals);
      return Number.isSafeInteger(animals) && animals > 0
        ? { animals }
        : { error: 'Cadastre o total de animais do integrado.' };
    }
    const matches = barns.filter((barn) => barn.nome_galpao === order.galpao);
    if (matches.length !== 1) return { error: 'Informe um galpão cadastrado e sem duplicidade para esta carga.' };
    const animals = Number(matches[0].animais_alojados);
    return Number.isSafeInteger(animals) && animals > 0
      ? { animals }
      : { error: 'Cadastre a quantidade de animais deste galpão.' };
  }

  function planSuggestedLoads(phases, farmAnimals, barns, orders, selectedBarn, maxLoad, aggregate = false) {
    if (!Number.isSafeInteger(maxLoad) || maxLoad <= 0) throw new Error('Capacidade por carga inválida.');
    const groups = barns.length && !aggregate
      ? barns.filter((barn) => !selectedBarn || barn.nome_galpao === selectedBarn)
        .map((barn) => ({ name: barn.nome_galpao, animals: Number(barn.animais_alojados) }))
      : [{ name: '', animals: Number(farmAnimals) }];
    const warnings = [];
    if (!aggregate && barns.length && !selectedBarn) {
      const unmatched = orders.filter((order) => !barns.some((barn) => barn.nome_galpao === order.galpao));
      if (unmatched.length) warnings.push(`${unmatched.length} carga(s) sem galpão cadastrado não foram incluídas nas sugestões.`);
      const distributed = barns.reduce((sum, barn) => sum + Number(barn.animais_alojados), 0);
      if (Number.isFinite(distributed) && Number(farmAnimals) !== distributed) {
        warnings.push('O total de animais do integrado difere da soma dos galpões; confira o cadastro.');
      }
    } else if (!aggregate && !barns.length && orders.some((order) => order.galpao)) {
      warnings.push('Há cargas vinculadas a galpões não cadastrados; elas não foram incluídas nas sugestões.');
    }
    const plans = groups.map((group) => {
      if (group.name && groups.filter((item) => item.name === group.name).length > 1) {
        return { ...group, loads: [], dates: [], error: 'Há galpões com nomes duplicados; corrija o cadastro.' };
      }
      if (!Number.isSafeInteger(group.animals) || group.animals <= 0) {
        return { ...group, loads: [], dates: [], error: 'Cadastre uma quantidade válida de animais.' };
      }
      const groupOrders = aggregate ? orders : orders.filter((order) => group.name ? order.galpao === group.name : !order.galpao);
      const phaseData = phaseProjection(phases, group.animals, groupOrders);
      const mostAdvanced = groupOrders.reduce((max, order) =>
        Math.max(max, phaseData.findIndex((phase) => phase.sigla === order.fase)), -1);
      const loads = [];
      phaseData.forEach((phase, index) => {
        if (index < mostAdvanced) return;
        let remaining = Math.max(0, Number(phase.falta) || 0);
        while (remaining > 0) {
          const quantity = Math.min(maxLoad, remaining);
          loads.push({ fase: phase.sigla, quantidade: quantity });
          remaining = Math.round((remaining - quantity) * 100) / 100;
        }
      });
      return { ...group, loads, ...scheduleSuggestedLoads(groupOrders, loads, group.animals) };
    });
    return { plans, warnings };
  }

  return { project, estimateLoad, scheduleSuggestedLoads, phaseProjection, orderAnimals, planSuggestedLoads };
}));
