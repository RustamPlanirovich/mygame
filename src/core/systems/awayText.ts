/**
 * «ВАС НЕ БЫЛО» СЛОВАМИ (bigplan 77): окно «С возвращением», запись в «Журнале» и строка «Если уйти сейчас» в «Складе».
 *
 * Окно начиналось с крупных «75 %» и советовало «постройте хранилища», потому что полон накопитель. На вопросы, с
 * которыми возвращаются, — работала ли база и что теперь делать — ответа не было. Поэтому сначала итог одной строкой,
 * потом то, что стоит прямо сейчас, со ссылкой на место, и только потом — что прибыло.
 *
 * Здесь только слова и порядок: числа считает offlineProgress.ts, рисуют OfflineMiningModal и WarehousePopover.
 */
import type { ResourceType } from '../gameTypes';
import { POLICIES } from '../constants/policies';
import { DEMON_BALANCE } from '../constants/progression';
import { awaySpan, goodsName, inlineName, listNames } from '../i18n/away';
import { plural } from '../i18n/plural';
import { resourceLabel } from '../i18n/label';
import { wholeNumber } from '../i18n/rewardLabel';
import type { GoalTarget } from './goalLinks';
import { OFFLINE_EFFICIENCY, OFFLINE_MAX_SECONDS, type OfflineMiningReport } from './offlineProgress';

/** Строка со ссылкой на место. */
export interface AwayRow {
  text: string;
  target?: GoalTarget;
}
export interface AwayAmount {
  /** Нет — это не товар, а политика. */
  resource?: ResourceType;
  label: string;
  amount: string;
  note?: string;
}

export interface AwayStory {
  title: string;
  headline: string;
  stopped: AwayRow[];
  came: AwayAmount[];
  spent: AwayAmount[];
  happened: AwayRow[];
  foot: string;
  /** Строка про «Ночную смену»: включить или чего не хватило. */
  night?: AwayRow;
  /** Стоят склады — рядом с «Забрать» нужна вторая кнопка. */
  storesFull: boolean;
}

const percent = (share: number): string => `${Math.round(share * 100)} %`;

/** Почему встала — одна главная причина: полные склады, сырьё, энергия, жилы. */
function reason(report: OfflineMiningReport): string {
  const full = report.full.filter((r) => r !== 'energy').length;
  if (full > 0) {
    if (full >= report.goods) return report.goods === 1 ? 'склад полон' : 'полны все склады';
    return `${plural(full, 'полон', 'полны', 'полны')} ${full} ${plural(full, 'склад', 'склада', 'складов')} из ${report.goods}`;
  }
  const dry = [...new Set(report.starving.map((row) => row.resource))];
  if (dry.includes('energy')) return 'кончилась энергия';
  if (dry.length > 0) return `кончилось сырьё — ${listNames(dry.map(goodsName))}`;
  if (report.ruined.length > 0) return report.ruined.length === 1 ? 'кончилась жила' : 'кончились жилы';
  return '';
}

function headline(report: OfflineMiningReport): string {
  if (report.goods === 0) return 'Добывать без вас было некому: на базе нет работающих заводов и шахт.';
  const why = reason(report);
  switch (report.work.kind) {
    case 'all':
      return 'База работала всё время.';
    case 'none':
      return `База стояла всё время${why ? `: ${why}` : ''}.`;
    case 'stopped':
      return `База работала ${awaySpan(report.work.seconds)}, потом встала${why ? `: ${why}` : ''}.`;
    case 'slowed':
      return `База сбавила ход до ${percent(report.work.share)}${why ? `: ${why}` : ''}.`;
  }
}

/** Больше трёх строк одного вида — уже список, а не новость. */
const ROWS = 3;

function stoppedRows(report: OfflineMiningReport, nameOf: (id: string) => string): AwayRow[] {
  const rows: AwayRow[] = [];
  const full = report.full.filter((r) => r !== 'energy');
  if (full.length > 0) {
    rows.push({ text: `${full.length === 1 ? 'Склад полон' : 'Склады полны'}: ${listNames(full.map(goodsName))}`, target: { to: 'warehouse' } });
  }
  const starving = new Map<ResourceType, string[]>();
  for (const row of report.starving) starving.set(row.resource, [...(starving.get(row.resource) ?? []), ...row.tiles]);
  const dry = [...starving].sort((a, b) => b[1].length - a[1].length);
  for (const [resource, tiles] of dry.slice(0, ROWS)) {
    rows.push(
      resource === 'energy'
        ? { text: `Не хватает энергии — ${tiles.length} ${plural(tiles.length, 'здание', 'здания', 'зданий')}`, target: { to: 'section', section: 'power' } }
        : { text: `Нет сырья: ${goodsName(resource)} — ${tiles.length} ${plural(tiles.length, 'завод', 'завода', 'заводов')}`, target: { to: 'tile', key: tiles[0] } },
    );
  }
  if (dry.length > ROWS) rows.push({ text: `Нет ещё ${dry.length - ROWS} ${plural(dry.length - ROWS, 'вида', 'видов', 'видов')} сырья`, target: { to: 'section', section: 'chains' } });
  for (const { tile, building } of report.ruined.slice(0, ROWS)) {
    rows.push({ text: `Жила кончилась: ${nameOf(building)} (${tile.replace(',', ', ')})`, target: { to: 'tile', key: tile } });
  }
  const more = report.ruined.length - ROWS;
  if (more > 0) rows.push({ text: `Кончились ещё ${more} ${plural(more, 'жила', 'жилы', 'жил')}`, target: { to: 'tile', key: report.ruined[ROWS].tile } });
  return rows;
}

function happenedRows(report: OfflineMiningReport, nameOf: (id: string) => string): AwayRow[] {
  const rows: AwayRow[] = report.done.slice(0, ROWS).map(({ tile, building, kind, level }) => ({
    text: kind === 'upgrade' ? `Улучшено: ${nameOf(building)}${level ? `, ур. ${level}` : ''}` : `Построено: ${nameOf(building)}`,
    target: { to: 'tile', key: tile },
  }));
  const more = report.done.length - ROWS;
  if (more > 0) rows.push({ text: `Достроено ещё ${more} ${plural(more, 'здание', 'здания', 'зданий')}` });
  if (report.contractsLost > 0) {
    rows.push({ text: `${report.contractsLost === 1 ? 'Истёк контракт' : `Истекли контракты: ${report.contractsLost}`}`, target: { to: 'market', tab: 'contracts' } });
  }
  if (report.expeditionDone) rows.push({ text: 'Экспедиция вернулась', target: { to: 'section', section: 'expedition' } });
  if (report.streakLost > 0) {
    const days = `${report.streakLost} ${plural(report.streakLost, 'день', 'дня', 'дней')}`;
    rows.push({ text: `Серия наград за вход прервалась (было ${days})`, target: { to: 'section', section: 'rewards' } });
  }
  return rows;
}

function nightRow(report: OfflineMiningReport): AwayRow | undefined {
  const night = report.nightShift;
  if (!night) return { text: `Поднять до ${percent(DEMON_BALANCE.NIGHT_SHIFT_EFFICIENCY)} — «Ночная смена»`, target: { to: 'icarus', tab: 'automation' } };
  if (night.paidShare >= 0.995) return undefined;
  return {
    text: `«Ночная смена» работала ${percent(night.paidShare)} времени: избытка энергии на неё не хватило`,
    target: { to: 'section', section: 'power' },
  };
}

/** Меньше единицы товара — шум: «+0.27» не прибавка. */
const SHOWN = 1;

export function tellAway(report: OfflineMiningReport, nameOf: (buildingId: string) => string): AwayStory {
  const came = report.gains
    .filter((g) => g.amount.gte(SHOWN))
    .map((g): AwayAmount => ({
      resource: g.resource,
      label: resourceLabel(g.resource),
      amount: `+${wholeNumber(g.amount)}`,
      ...(g.capped ? { note: g.fullAfter === undefined || g.fullAfter < 60 ? 'полон' : `полон за ${awaySpan(g.fullAfter)}` } : {}),
    }));
  const spent = report.spent
    .filter((s) => s.amount.gte(SHOWN))
    .map((s): AwayAmount => ({
      resource: s.resource,
      label: resourceLabel(s.resource),
      amount: `−${wholeNumber(s.amount)}`,
      ...(s.lastedSeconds === undefined ? {} : { note: `хватило на ${awaySpan(s.lastedSeconds)}` }),
    }));
  if (report.policies) {
    const { ids, spent: influence, offAfter } = report.policies;
    spent.push({
      label: ids.length === 1 ? `«${POLICIES[ids[0]]?.name ?? 'Политика'}»` : 'Содержание политик',
      amount: `−${wholeNumber(influence)} влияния`,
      ...(offAfter === null ? {} : { note: `кончилось через ${awaySpan(offAfter)}` }),
    });
  }
  const base = report.nightShift && report.nightShift.paidShare >= 0.995 ? report.efficiency : OFFLINE_EFFICIENCY;
  const trimmed = report.creditedSeconds < report.elapsedSeconds;
  const night = nightRow(report);
  return {
    title: `Вас не было ${awaySpan(report.elapsedSeconds)}`,
    headline: headline(report),
    stopped: stoppedRows(report, nameOf),
    came,
    spent,
    happened: happenedRows(report, nameOf),
    foot:
      `Без вас база идёт на ${percent(base)} и не дольше ${awaySpan(OFFLINE_MAX_SECONDS)}${trimmed ? ' — столько и засчитано' : ''}. ` +
      'Исследования, влияние, продажи и бои ждут вас.',
    ...(night ? { night } : {}),
    storesFull: report.full.some((r) => r !== 'energy'),
  };
}

/** То же одним абзацем — для «Журнала»: окно закрыли, а посмотреть ещё раз негде. */
export function awayNotice(story: AwayStory): { title: string; message: string } {
  const amounts = (rows: readonly AwayAmount[]) => rows.map((r) => `${inlineName(r.label)} ${r.amount}${r.note ? ` (${r.note})` : ''}`).join(', ');
  const message = [
    story.headline,
    ...story.stopped.map((r) => `${r.text}.`),
    story.came.length > 0 ? `Пришло: ${amounts(story.came)}.` : '',
    story.spent.length > 0 ? `Потрачено: ${amounts(story.spent)}.` : '',
    ...story.happened.map((r) => `${r.text}.`),
  ];
  return { title: story.title, message: message.filter(Boolean).join(' ') };
}
