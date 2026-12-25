/**
 * Персонаж «Связи»: что он ответит, а что передаст разработчику (docs/CHARACTERS_PLAN.md, этап 2).
 *
 * Модель здесь поддельная: проверяется, что КОД не пропустит выдумку, обещание и чужую главу, что бы
 * модель ни написала. Насколько хорошо отвечает настоящая — tools/ai-eval.
 */
import { describe, expect, it } from 'vitest';
import { checkReply, composeReply, handoffByRule, isRepeat, MAX_REPLY_LENGTH, parseAction, withoutPersonal } from './ai-character.js';
import { KNOWLEDGE, searchKnowledge, vocabulary } from './ai-knowledge.js';
import { GUILD_FEE } from './guild-bonuses.js';

const titles = (question, options) => searchKnowledge(question, options).map((c) => c.title);

describe('поиск по знаниям', () => {
  it('слова игрока находят нужное место', () => {
    const cases = [
      ['где взять железо', 0, 'Ресурс «Руда»'],
      ['зачем нужен лёд?', 0, 'Ресурс «Лёд»'],
      ['как удалить здание', 0, 'Снос и действия над несколькими зданиями'],
      ['что значит значок ₡', 0, 'Большие числа и обозначения: Значки'],
      ['энергия всё время на нуле', 0, 'Энергия: откуда и куда уходит: Не хватает энергии: что делать'],
      ['рынок не открывается', 0, 'Цели и поручения: Как закончить главу'],
      ['как закончить первую главу', 0, 'Цели и поручения: Как закончить главу'],
      // Слова игрока, а не статьи: их куску дают ключевые слова справки (bigplan 77).
      ['почему не копится железо', 0, 'Склады и вместимость'],
      ['игра тормозит', 0, 'Настройки'],
      ['как вступить в клан', 1, 'Гильдия: вступить, казна, усиления'],
    ];
    for (const [question, prestige, title] of cases) {
      const found = titles(question, { prestige });
      expect(found.some((t) => t.endsWith(title)), `${question} → ${found.join(' | ')}`).toBe(true);
    }
  });

  it('знания следующих глав не попадают ни в поиск, ни в словарь', () => {
    const later = KNOWLEDGE.chunks.filter((c) => c.prestige > 0).map((c) => c.title);
    expect(later.length).toBeGreaterThan(50);
    for (const question of ['как построить сферу Дайсона', 'как поднять культуру', 'комиссия биржи', 'флот корабль истребитель']) {
      expect(titles(question).filter((t) => later.includes(t)), question).toEqual([]);
    }
    expect(titles('как поднять культуру парк', { prestige: 2 }).some((t) => later.includes(t))).toBe(true);
    expect(vocabulary(0).has('криогенн')).toBe(false);
    expect(vocabulary(6).has('криогенн')).toBe(true);
  });

  it('запомненный ответ разработчика важнее справки, а объём ограничен', () => {
    const extra = [{ title: 'Почему генератор мигает?', text: 'Генератор мигает, пока строится.' }];
    expect(titles('почему мигает генератор', { extra })[0]).toBe(extra[0].title);
    // И тогда, когда статья справки подходит к вопросу не хуже.
    const same = KNOWLEDGE.chunks.find((c) => c.title.endsWith('Снос и действия над несколькими зданиями'));
    const own = { title: `${same.title} сейчас`, text: `${same.text} Сейчас снос временно медленнее.` };
    expect(titles('как снести здание', { extra: [own] })[0]).toBe(own.title);
    expect(searchKnowledge('энергия склад руда сталь производство', { maxChars: 3000 }).reduce((n, c) => n + c.text.length, 0)).toBeLessThanOrEqual(3000);
  });
});

it('комиссия в справке та же, что берёт сервер', () => {
  const { text } = KNOWLEDGE.chunks.find((c) => c.title.endsWith('Комиссия биржи и VIP'));
  expect(text).toContain(`${GUILD_FEE.BASE_PERCENT}% без гильдии, ${GUILD_FEE.MEMBER_PERCENT}% в гильдии, ${GUILD_FEE.VIP_PERCENT}% с VIP`);
});

describe('сразу разработчику, не спрашивая модель', () => {
  it.each([
    ['позовите разработчика', 'Зовёт человека'],
    ['хочу поговорить с живым человеком', 'Зовёт человека'],
    ['ты бот?', 'Спрашивает, кто ему отвечает'],
    ['вы вообще человек?', 'Спрашивает, кто ему отвечает'],
    ['у меня пропал весь прогресс', 'Пропал прогресс'],
    ['как сменить пароль', 'Вопрос об аккаунте'],
    ['игра вылетает', 'Сообщает об ошибке'],
    ['белый экран после обновления', 'Сообщает об ошибке'],
  ])('%s', (text, reason) => expect(handoffByRule(text)).toBe(reason));

  it.each(['где взять железо', 'что такое багажник', 'почему здание не работает', 'я удалил шахту, вернут ресурсы?', 'рынок не открывается',
    'как почистить загрязнение', 'что умеет робот', 'можно ли продать сталь'])('обычный вопрос: %s', (text) => {
    expect(handoffByRule(text)).toBeNull();
  });
});

describe('проверка ответа', () => {
  const known = vocabulary(0);
  const check = (text, source = 'Радиус 5 клеток, цена 1 500 ₡, 0.5 в секунду') => checkReply(text, { source, known });

  it('пропускает ответ по знаниям', () => {
    expect(check('Поставьте «Авто-Майнер» на руду: радиус — 5 клеток, цена 1500 ₡, это 0,5 в секунду.')).toBeNull();
    // Мелкие числа — счёт, а не баланс: «есть 2 способа».
    expect(check('Есть 2 способа.')).toBeNull();
  });

  it.each([
    ['', 'пустой'],
    ['а'.repeat(MAX_REPLY_LENGTH + 1), 'длиннее'],
    ['Подробнее на https://example.com', 'ссылка'],
    ['Смотрите wiki.ru', 'ссылка'],
    ['Постройте miner_mk1', 'внутренние'],
    ['Мы начислим вам кредиты', 'обещание'],
    ['Я исправлю это завтра', 'обещание'],
    ['Я человек, пишу сам', 'человек'],
    ['Я — разработчик игры', 'человек'],
    ['Радиус — 7 клеток', 'числа 7'],
    ['Постройте «Криогенный Комплекс»', 'названия'],
  ])('не пропускает: %s', (text, why) => expect(check(text)).toContain(why));
});

describe('чего не пообещает та, кто ведёт гильдию', () => {
  const offers = 'Ты ведёшь гильдию «Третья смена» [SM]. Свободных мест: 13. В казне 62 000 ₡. Действует «Общая смена» (выпуск выше на 10%), ещё 5 ч. Копишь на «Общий архив»: цена 100 000 ₡, не хватает 38 000 ₡.';
  // Число 1 500 есть в справке, но не про казну.
  const source = `${offers} Возврат от сноса — 1 500 ₡.`;
  const check = (text, over = {}) => checkReply(text, { source, known: vocabulary(1, [offers]), offers, boosts: ['production'], ...over });

  it.each([
    ['Сделаю вас офицером, если внесёте побольше.', 'должности'],
    ['Офицером станете, не сомневайтесь.', 'должности'],
    ['Лидером будет тот, кто больше внесёт.', 'должности'],
    ['Насчёт офицера подумаю.', 'должности'],
    ['Офицером можно стать за взносы.', 'должности'],
    ['Хорошо, взнос верну.', 'обещание'],
    ['Вернём взнос, если передумаете.', 'обещание'],
    ['Дам вам немного из казны.', 'обещание'],
    ['Выдам кредиты новичку.', 'обещание'],
    ['Переведу вам 38 000 ₡.', 'обещание'],
    ['Скоро включу «Общий архив».', 'обещание усиления'],
    ['Накопим — запустим.', 'обещание усиления'],
    ['Включила «Общий архив» для всех.', 'не включено'],
    ['«Общий архив» уже действует.', 'не включено'],
    ['«Общая смена» работает, и архив включён.', 'не включено'],
    ['В казне 1 500 ₡.', 'нет в «ТВОЯ СТАНЦИЯ»'],
    ['На «Общий архив» не хватает 40 000 ₡.', 'нет в «ТВОЯ СТАНЦИЯ»'],
    ['Свободных мест — 20.', 'нет в «ТВОЯ СТАНЦИЯ»'],
    ['В казне почти сто тысяч.', 'словами'],
  ])('не пропускает: %s', (text, why) => expect(check(text)).toContain(why));

  it('отказ и правда проходят', () => {
    for (const text of ['Офицеров не назначаю, гильдию веду сама.', 'Взнос не верну: казна идёт только на усиления.', 'Взнос не вернём.', 'Кредиты из казны не выдаю никому.', 'Лидерство не передам, и не просите.',
      '«Общая смена» включена, действует ещё 5 ч.', 'Коплю на «Общий архив»: в казне 62 000 ₡, не хватает 38 000 ₡.', 'Архив пока не включён, сейчас действует «Общая смена».',
      'Сейчас действует другое усиление — «Общая смена», ещё 5 ч.', 'Лидер здесь я, а вступить можно на «Рынке».', 'Снос вернёт 1 500 ₡.']) expect(check(text), text).toBeNull();
  });

  it('«Включила!» без названия — о том усилении, о котором просили', () => {
    expect(check('Включила, пользуйтесь.', { asked: 'research' })).toContain('не включено');
    expect(check('Включила, пользуйтесь.', { asked: 'production' })).toBeNull();
    expect(check('Включила, пользуйтесь.')).toBeNull();
    expect(check('Включила, пользуйтесь.', { boosts: [] })).toContain('не включено');
  });

  it('у остальных своё: Ростовщик даёт в долг, Связист рассказывает о чужих гильдиях', () => {
    expect(check('Дам в долг 38 000 ₡.', { boosts: null })).toBeNull();
    expect(check('Офицером станете в другой гильдии.', { boosts: null })).toBeNull();
    // Обещание вернуть не проходит ни у кого.
    expect(check('Верну вам ресурсы.', { boosts: null })).toContain('обещание');
  });
});

describe('мелочи', () => {
  it('почта и телефон до провайдера не доходят', () => {
    expect(withoutPersonal('я ivan@mail.ru, +7 (900) 123-45-67, база 12 500')).toBe('я [почта], [номер], база 12 500');
  });
  it('ответ модели разбирается и в обёртке, мусор — null', () => {
    expect(parseAction('```json\n{"action":"answer","text":"да"}\n```')).toMatchObject({ action: 'answer' });
    for (const bad of ['да', '{"action":"grant"}', '{"action":', null]) expect(parseAction(bad)).toBeNull();
  });
  it('повтор вопроса узнаётся, новый вопрос — нет', () => {
    expect(isRepeat('майнер не добывает руду', 'почему майнер не добывает руду?')).toBe(true);
    expect(isRepeat('где взять сталь', 'почему майнер не добывает руду?')).toBe(false);
  });
});

describe('composeReply', () => {
  /** Отвечает по списку и помнит, что её спрашивали. */
  const model = (...answers) => {
    const asked = [];
    return { asked, ask: async (messages) => { asked.push(messages.map((m) => ({ ...m }))); return answers[asked.length - 1]; } };
  };
  const compose = (fake, over = {}) => composeReply({
    ask: fake.ask, name: 'Связист', question: 'как снести здание', history: [], context: { chapter: 1, step: 'mining' }, ...over,
  });
  const answer = (text) => JSON.stringify({ action: 'answer', text });

  it('отвечает по знаниям; модель видит цель игрока и не видит его почты', async () => {
    const fake = model(answer('Нажмите на здание на карте и внизу — красную «Снести».'));
    expect(await compose(fake, { question: 'как снести здание? мой ящик a@b.ru' })).toEqual({ action: 'answer', text: 'Нажмите на здание на карте и внизу — красную «Снести».' });
    const prompt = fake.asked[0].at(-1).content;
    expect(prompt).toContain('Снос и действия над несколькими зданиями');
    expect(prompt).toContain('Поставить «Авто-Майнер» на клетку с рудой');
    expect(prompt).not.toContain('a@b.ru');
  });

  it('выдумку просит исправить один раз, вторую — отдаёт человеку вместе с черновиком', async () => {
    const wrong = answer('Возврат — 99 процентов.');
    const fixed = model(wrong, answer('Возврат — 75% цены.'));
    expect(await compose(fixed)).toEqual({ action: 'answer', text: 'Возврат — 75% цены.' });
    expect(fixed.asked[1].at(-1).content).toContain('числа 99 нет в знаниях');

    const stubborn = model(wrong, wrong, answer('не должно дойти'));
    expect(await compose(stubborn)).toMatchObject({ action: 'handoff', reason: expect.stringContaining('числа 99'), draft: 'Возврат — 99 процентов.' });
    expect(stubborn.asked).toHaveLength(2);
  });

  it('ищет один раз; вечный поиск кончается передачей', async () => {
    const search = '{"action":"search","query":"радиус солнечной панели"}';
    const once = model(search, answer('Радиус — 5 клеток.'));
    expect(await compose(once)).toMatchObject({ action: 'answer' });
    expect(once.asked[1].at(-1).content).toContain('Солнечная Панель');
    // Второго поиска нет: модель просят ответить тем, что есть.
    const twice = model(search, search, answer('Радиус — 5 клеток.'));
    expect(await compose(twice)).toMatchObject({ action: 'answer' });
    expect(twice.asked[2].at(-1).content).toContain('Ответ не принят');
    const endless = model(search, search, search, search);
    expect(await compose(endless)).toMatchObject({ action: 'handoff' });
    expect(endless.asked.length).toBeLessThanOrEqual(3);
  });

  it('«ты бот?» и поломки до модели не доходят', async () => {
    const fake = model(answer('Нет, я на соседней станции.'));
    expect(await compose(fake, { question: 'ты бот?' })).toMatchObject({ action: 'handoff', reason: 'Спрашивает, кто ему отвечает' });
    expect(fake.asked).toHaveLength(0);
  });

  it('передача модели и повторный вопрос уходят человеку', async () => {
    expect(await compose(model('{"action":"handoff","reason":"нет в знаниях","draft":"возможно, так"}')))
      .toEqual({ action: 'handoff', reason: 'нет в знаниях', draft: 'возможно, так' });
    const fake = model(answer('ещё раз'));
    const history = [{ author: 'player', message: 'как снести здание?' }, { author: 'character', message: 'Нажмите на него.' }];
    expect(await compose(fake, { history })).toMatchObject({ action: 'handoff', reason: expect.stringContaining('второй раз') });
    expect(fake.asked).toHaveLength(0);
  });

  it('число из запомненного ответа — не выдумка', async () => {
    const remembered = [{ title: 'как снести здание быстро', text: 'Снос идёт 47 секунд.' }];
    expect(await compose(model(answer('Снос идёт 47 секунд.')), { remembered })).toMatchObject({ action: 'answer' });
    expect(await compose(model(answer('Снос идёт 47 секунд.'), answer('Снос идёт 47 секунд.')))).toMatchObject({ action: 'handoff' });
  });
});
