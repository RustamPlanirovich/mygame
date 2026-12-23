/** Отказ с готовым телом ответа: бросается из транзакции, чтобы она откатилась целиком. */
export class Refusal extends Error {
  constructor(status, error, extra = {}) {
    super(error);
    this.status = status;
    this.body = { ok: false, error, ...extra };
  }
}
