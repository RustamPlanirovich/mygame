/**
 * Есть ли мышь. На телефоне фокус в поле ввода тут же поднимает клавиатуру на пол-экрана — поверх того, за чем
 * открыли окно (bigplan 77): сам в поле он встаёт только там, где мышь есть.
 */
export const hasMouse = (): boolean => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
