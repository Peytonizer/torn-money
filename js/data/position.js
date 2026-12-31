/**
 * Reads the user's own cash, shares and bank merits. Needs a Limited key, or a custom key with the
 * money, stocks and merits selections. Each part is separate, so a narrower key still fills in
 * what it can. Returns only the parts that worked, with the reasons for any that did not.
 */
export async function loadPosition({ client, catalogue, now = () => Math.floor(Date.now() / 1000) }) {
  const position = {};
  const problems = [];
  let deposit = null;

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
    deposit = money.city_bank?.until > now() ? money.city_bank : null;
    position.bankBusy = Boolean(deposit);
  });
  await part('Shares', async () => {
    const { stocks } = await client.request('/user/stocks');
    position.shares = Object.fromEntries(stocks.map((stock) => [stock.id, stock.shares]));
  });
  await part('Bank merits', async () => {
    const id = await catalogue.getBankMeritId();
    if (id === null) throw new Error('Torn did not list a bank interest merit.');
    const { merits } = await client.request('/user/merits');
    position.merits = merits.upgrades.find((upgrade) => upgrade.id === id)?.level ?? 0;
  });
  return { position, deposit, problems };
}
