/**
 * ТЕКСТ УВЕДОМЛЕНИЯ С СЕРВЕРА (bigplan 77). Сервер пишет его целиком, но название товара правит администратор, а вид
 * числа — один на всю игру, и то и другое знает клиент. Поэтому на их местах в тексте стоят знаки подстановки:
 * «Продажа «{steel}»: {100} за {882.13} ₡» → «Продажа «Сталь»: 100 за 882 ₡».
 *
 * Незнакомый знак показывается как есть, без скобок: сервер бывает новее вкладки, а пустое место в тексте хуже.
 */
import { RESOURCE_LABEL } from '../constants/labels';
import { D } from '../math/format';
import { pieces } from '../systems/spotDeal';
import { resourceLabel } from './label';

const TOKEN = /\{([^{}]*)\}/g;
const NUMBER = /^\d+(\.\d+)?$/;

export const noticeText = (text: string): string =>
  text.replace(TOKEN, (_, token: string) =>
    NUMBER.test(token) ? pieces(D(token)) : Object.hasOwn(RESOURCE_LABEL, token) ? resourceLabel(token) : token);
