/** Диагностика экономики доступна только сотрудникам; игровой профиль не раскрывает служебные поля. */
export function createTradingGuildMetrics(app, pool, authMiddleware, requireRole) {
  app.get('/api/admin/trading-guild', authMiddleware, requireRole('moderator'), async (_req, res) => {
    try {
      const owner = (await pool.query('SELECT * FROM trading_guild_state')).rows[0];
      if (!owner) return res.json({ ok: true, guild: null });
      const [balances, flows, loans, orders, trades] = await Promise.all([
        pool.query('SELECT resource, available::text, locked::text FROM market_vault WHERE player_id=$1', [owner.player_id]),
        pool.query(`SELECT reason, resource, SUM(delta)::text AS amount FROM market_vault_ledger
          WHERE player_id=$1 AND created_at > NOW()-INTERVAL '24 hours' GROUP BY reason,resource`, [owner.player_id]),
        pool.query(`SELECT
          COALESCE(SUM(remaining_balance) FILTER (WHERE borrower_id=$1),0)::text AS debt,
          COALESCE(SUM(remaining_balance) FILTER (WHERE lender_id=$1),0)::text AS receivables,
          COALESCE(SUM(guarantee_credits) FILTER (WHERE borrower_id=$1),0)::text AS reserved,
          COUNT(*) FILTER (WHERE borrower_id=$1 AND remaining_balance>0 AND due_date<NOW())::int AS overdue
          FROM p2p_loans WHERE lender_id=$1 OR borrower_id=$1`, [owner.player_id]),
        pool.query("SELECT resource, order_type, (quantity-quantity_filled)::text AS remaining FROM market_orders WHERE player_id=$1 AND status IN ('open','partial')", [owner.player_id]),
        pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(total_amount),0)::text AS volume FROM market_trades
          WHERE (buyer_id=$1 OR seller_id=$1) AND executed_at>NOW()-INTERVAL '24 hours'`, [owner.player_id]),
      ]);
      res.json({ ok: true, guild: { id: owner.guild_id, tradingEnabled: owner.enabled,
        lendingEnabled: Boolean(owner.state.lendingEnabled), lastStepAt: owner.state.lastAt,
        completedProjects: owner.state.completed, balances: balances.rows, flows24h: flows.rows,
        loans: loans.rows[0], openOrders: orders.rows, trades24h: trades.rows[0] } });
    } catch (error) {
      console.error('[trading-guild] метрики:', error.message);
      res.status(500).json({ ok: false, error: 'Не удалось загрузить состояние гильдии.' });
    }
  });
}
