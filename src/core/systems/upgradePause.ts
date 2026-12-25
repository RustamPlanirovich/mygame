/**
 * ВО ЧТО ОБОЙДЁТСЯ ПРОСТОЙ НА ВРЕМЯ УЛУЧШЕНИЯ (bigplan 77).
 *
 * Здание до конца работы не выпускает ничего, но узнавали об этом после нажатия: выделил все восемь генераторов,
 * «+5» — и станция во время атаки 27 секунд сидела без тока. Потерю называем до нажатия, рядом со сроком.
 */
export interface UpgradePause {
  /** Сколько выработки уйдёт на это время, ⚡/с. */
  energy: number;
  /** Встанут все источники сразу: выработки не останется вовсе. */
  blackout: boolean;
}

/** `flows` — вклад клеток из энергобаланса (`energyFlow.tiles`): больше нуля — здание вырабатывает. */
export function upgradePause(flows: Readonly<Record<string, number>>, keys: Iterable<string>): UpgradePause {
  let energy = 0;
  let sources = 0;
  for (const key of new Set(keys)) {
    const flow = flows[key] ?? 0;
    if (flow <= 0) continue;
    energy += flow;
    sources += 1;
  }
  // Считаем все источники, только если под улучшение ушёл хоть один: клеток тысячи.
  const all = sources > 0 ? Object.values(flows).filter((flow) => flow > 0).length : 0;
  return { energy, blackout: sources > 0 && sources === all };
}
