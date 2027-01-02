import { rigPerks } from '../core/oilrig.js';

/**
 * Reads the user's own cash, shares and bank merits. Needs a Limited key, or a custom key with the
 * money, stocks and merits selections. Each part is separate, so a narrower key still fills in
 * what it can. Returns only the parts that worked, with the reasons for any that did not.
 */
export async function loadPosition({ client, catalogue, now = () => Math.floor(Date.now() / 1000) }) {
  const position = {};
  const problems = [];

  async function part(label, action) {
    try {
      await action();
    } catch (error) {
      // Without access every part fails the same way, so the reason alone is enough for the caller.
      problems.push(error.code ? error.message : `${label}: ${error.message}`);
    }
  }
  await part('Cash', async () => {
    const { money } = await client.request('/user/money');
    // Company and faction money is not personal cash to invest, so it is left out.
    position.cash = money.wallet + money.vault + money.cayman_bank;
    const bank = money.city_bank;
    // Torn's `amount` is what the deposit pays back, profit included (checked against a live response, 2026-12-31).
    position.deposit = bank?.until > now()
      ? { principal: bank.amount - bank.profit, profit: bank.profit, payout: bank.amount, until: bank.until, start: bank.invested_at ?? null }
      : null;
    position.bankBusy = Boolean(position.deposit);
  });
  await part('Shares', async () => {
    const { stocks } = await client.request('/user/stocks');
    position.shares = Object.fromEntries(stocks.map((stock) => [stock.id, stock.shares]));
    position.holdings = Object.fromEntries(stocks.map(({ id, shares, bonus, transactions }) => {
      const bought = transactions.reduce((sum, lot) => sum + lot.shares, 0);
      return [id, {
        progress: bonus.progress,
        available: bonus.available,
        // Only trusted when the purchases listed add up to the shares held.
        paid: bought === shares ? transactions.reduce((sum, lot) => sum + lot.shares * lot.price, 0) : null,
      }];
    }));
  });
  await part('Bank merits', async () => {
    const id = await catalogue.getBankMeritId();
    if (id === null) throw new Error('Torn did not list a bank interest merit.');
    const { merits } = await client.request('/user/merits');
    position.merits = merits.upgrades.find((upgrade) => upgrade.id === id)?.level ?? 0;
  });
  // Job details are extra: a custom key without them should not count as a failed load.
  let jobProblem = null;
  try {
    const { job } = await client.request('/user/job');
    position.rig = null;
    if (job?.type === 'company') {
      const companies = await catalogue.getCompanies();
      if (rigPerks(job, companies, 0)) {
        const { jobpoints } = await client.request('/user/jobpoints');
        const held = jobpoints.companies.find((entry) => entry.company.id === job.type_id)?.points ?? 0;
        position.rig = rigPerks(job, companies, held);
      }
    }
  } catch (error) {
    jobProblem = error.message;
  }
  return { position, problems, jobProblem };
}
