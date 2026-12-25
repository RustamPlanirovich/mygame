/** Знания персонажа «Связи» — это справка игры: отставший файл отвечал бы игрокам по старым правилам. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SCENARIO } from '../../../core/constants/scenario';
import { buildAiKnowledge } from './aiKnowledge';

const knowledge = buildAiKnowledge();

it('server/ai-knowledge.json совпадает с игрой — иначе npm run gen:knowledge', () => {
  const saved = JSON.parse(readFileSync('server/ai-knowledge.json', 'utf8'));
  expect(saved.steps).toEqual(knowledge.steps);
  // Сравнение по кускам: разница в одном из полутысячи видна по названию.
  expect(saved.chunks.map((c: { title: string }) => c.title)).toEqual(knowledge.chunks.map((c) => c.title));
  saved.chunks.forEach((chunk: { title: string }, i: number) => expect(chunk, chunk.title).toEqual(knowledge.chunks[i]));
});

it('у каждой цели сценария написано, что сделать', () => {
  for (const { id } of SCENARIO) expect(knowledge.steps[id]?.action, id).toMatch(/^[А-Я].+\.$/);
});

it('внутренних id и пустых кусков в знаниях нет', () => {
  for (const { title, text } of knowledge.chunks) {
    expect(text.length, title).toBeGreaterThan(5);
    expect(`${title}\n${text}`, title).not.toMatch(/`|undefined|NaN|\[object|_mk\d/);
  }
});

it('чужие главы помечены: культура — с третьей, биржа — со второй, сюжет не пересказан', () => {
  const at = (title: string) => knowledge.chunks.find((c) => c.title.startsWith(title))?.prestige;
  expect(at('Здание «Парк»')).toBe(2);
  expect(at('По своей цене, игроки и сейф')).toBe(1);
  expect(at('Здание «Авто-Майнер')).toBe(0);
  expect(knowledge.chunks.some((c) => /^(Концовки|История)/.test(c.title))).toBe(false);
});
