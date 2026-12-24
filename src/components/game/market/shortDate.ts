/** «24.12, 18:05» — дата в строках сейфа, заявок и сделок. */
export const shortDateTime = (at: number | string): string =>
  new Date(at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
