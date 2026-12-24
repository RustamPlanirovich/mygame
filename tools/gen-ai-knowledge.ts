/** Пишет server/ai-knowledge.json — знания персонажа «Связи». Запуск: npm run gen:knowledge */
import { writeFileSync } from 'node:fs';
import { buildAiKnowledge } from '../src/components/game/help/aiKnowledge';

const knowledge = buildAiKnowledge();
writeFileSync(new URL('../server/ai-knowledge.json', import.meta.url), `${JSON.stringify(knowledge, null, 1)}\n`);
console.log(`Знания персонажа: ${knowledge.chunks.length} кусков, ${Object.keys(knowledge.steps).length} шагов.`);
