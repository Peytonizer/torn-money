import { torn } from '../api/torn.js';
import { BANK_RULES, EXPECTED_BASE_APR, NEAR_MISS, SALE_FEES, SHARE_SALE_FEE, SWAP_EXTRA_SALE_GAIN, SWAP_MIN_GAIN } from '../config.js';
import {
  bankApr, bestTerm, blockOption, blocksOwned, nextMerit,
} from '../core/allocate.js';
import { earlyFinish, pointWorth } from '../core/oilrig.js';
import { bestSwap, holdReturn, nearMiss, yearlyIncome } from '../core/swap.js';
import { valueStocks } from '../core/spare.js';
import { loadPosition } from '../data/position.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { depositPlan } from './deposit-plan.js';
import { amountInput, date, fill, h, money, number, percent, select, shortMoney, table } from './dom.js';

const dateTime = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
const when = (seconds) => `${dateTime.format(seconds * 1000)} Torn time`;

/** A length of time, for how much sooner a deposit ends. */
const early = (seconds) => (seconds < 86400 ? `${Math.round(seconds / 3600)} hours` : `${Math.round(seconds / 43200) / 2} days`);

const rate = (value) => `${(Math.round(value * 1000) / 10).toFixed(1)}%`;

export async function stocksPage(page, { items, catalogue, isCurrent }) {
  const heading = h('h1', {}, 'Stocks and bank');
  const loading = h('p', { className: 'status', role: 'status' }, 'Loading stocks and bank rates…');
  page.append(heading, loading);
  let listed;
  let terms;
  let pointPrice;
  try {
    [listed, terms, pointPrice] = await Promise.all([
      catalogue.getStocks(), catalogue.getBankTerms(), catalogue.getPointPrice(),
    ]);
  } catch (error) {
    loading.className = 'status bad';
    loading.textContent = error.message;
    return;
  }
  if (!isCurrent()) return;
  loading.remove();

  const settings = loadSettings();
  const { fee } = SALE_FEES[settings.saleVenue];
  const itemPrices = new Map(items.map((item) => [item.name.toLowerCase(), item.marketPrice]));
  const position = h('section', { className: 'panel' });
  const output = h('div');
  let notice = null;
  let jobProblem = null;
  // A deposit that has since ended no longer blocks the bank.
  if (settings.deposit && settings.deposit.until <= Date.now() / 1000) {
    Object.assign(settings, { deposit: null, bankBusy: false });
    saveSettings({ ...loadSettings(), deposit: null, bankBusy: false });
  }

  const endDate = () => date(Math.floor(settings.deposit.until / 86400));

  function update(changes) {
    Object.assign(settings, changes);
    // Re-read first, so a change made in another tab is not overwritten.
    saveSettings({ ...loadSettings(), ...changes });
    drawResults();
  }

  async function fillIn() {
    notice = { tone: '', text: 'Loading your position from Torn…' };
    drawPosition();
    const result = await loadPosition({ client: torn, catalogue });
    if (!isCurrent()) return;
    jobProblem = result.jobProblem;
    const filled = ['cash', 'shares', 'merits'].some((name) => name in result.position);
    notice = {
      tone: result.problems.length ? 'bad' : 'good',
      text: result.problems.length
        ? `${filled ? 'Some details could not be loaded.' : 'Nothing could be loaded.'} This needs a Limited key, or a custom key with money, stocks and merits. ${[...new Set(result.problems)].join(' ')}`
        : 'Loaded from Torn, and refreshed each time you open this page. Cash is your wallet, vault and Cayman balance.',
    };
    // Once it has worked, the page keeps itself up to date.
    update({ ...result.position, autoFill: result.problems.length === 0 });
    drawPosition();
  }

  function drawPosition() {
    fill(position,
      h('h2', {}, 'Your position'),
      h('div', { className: 'controls' },
        h('label', { className: 'field' }, 'Cash to invest', amountInput({
          value: settings.cash, label: 'Cash to invest', placeholder: 'e.g. 1.5b', blank: 0, onvalue: (cash) => update({ cash }),
        })),
        select('Bank merits', Array.from({ length: BANK_RULES.maxMerits + 1 }, (_, i) => [i, `${i} of ${BANK_RULES.maxMerits}`]), settings.merits, (value) => update({ merits: Number(value) })),
        h('button', { onclick: fillIn, disabled: notice?.tone === '' }, settings.autoFill ? 'Refresh from Torn' : 'Fill in from Torn')),
      h('label', { className: 'check' },
        h('input', { type: 'checkbox', checked: settings.bankBusy, onchange: (event) => {
          // Changing this by hand means the deposit loaded from Torn is no longer to be trusted.
          update({ bankBusy: event.currentTarget.checked, deposit: null });
          drawPosition();
        } }),
        'I have a bank deposit running, so I cannot add to it'),
      h('label', { className: 'check' },
        h('input', { type: 'checkbox', checked: settings.fillBank, onchange: (event) => update({ fillBank: event.currentTarget.checked }) }),
        'Keep the bank full, and buy shares only with what is left'),
      h('p', { className: 'muted small' }, 'Filling in needs a Limited or custom key. With a Public key, type your details here and your shares in the table below. They are saved only in this browser.'),
      notice && h('p', { className: `status ${notice.tone}`, role: 'status' }, notice.text),
      settings.deposit && h('p', {}, `Your ${shortMoney(settings.deposit.principal)} deposit ends on ${endDate()} and pays back ${shortMoney(settings.deposit.payout)}, including ${shortMoney(settings.deposit.profit)} profit.`),
      jobProblem && h('p', { className: 'muted small' }, `Your job could not be checked, so oil rig perks are left out. ${jobProblem}`));
  }

  function drawResults() {
    const stocks = valueStocks(listed, settings, { itemPrices, pointPrice, fee });
    const tci = stocks.find((stock) => stock.acronym === 'TCI');
    const ownsTci = Boolean(tci) && tci.shares >= tci.requirement;
    const longest = bestTerm(terms.map((term) => ({ ...term, apr: term.baseApr })));
    const { baseApr } = longest;
    const apr = bankApr(baseApr, settings.merits, ownsTci, BANK_RULES);
    // Fat Cat lifts the limit, so a 10-star oil rig changes every plan on this page.
    const limit = BANK_RULES.depositLimit * (1 + (settings.rig?.limitBoost ?? 0));
    const oddRate = baseApr < EXPECTED_BASE_APR.low || baseApr > EXPECTED_BASE_APR.high;

    const now = Date.now() / 1000;
    const finish = settings.deposit && earlyFinish({ now, until: settings.deposit.until, rig: settings.rig });
    const endsToday = Boolean(finish) && finish.endIfSpentNow <= now;
    let depositHeading = settings.deposit && `When your deposit ends on ${endDate()}`;
    if (endsToday) depositHeading = 'If you end your deposit now with job points';
    else if (finish && finish.end < settings.deposit.until) depositHeading += `, or ${date(Math.floor(finish.end / 86400))} with job points`;
    const situation = { stocks, tci, baseApr, merits: settings.merits, rules: BANK_RULES, fillBank: settings.fillBank };

    function planLines(plan, bankRoom) {
      const planApr = bankApr(baseApr, settings.merits, ownsTci || plan.buysTci, BANK_RULES);
      const lines = [];
      if (plan.buysTci) lines.push(h('li', {}, h('strong', {}, 'Buy TCI: '), `${number(tci.requirement - tci.shares)} shares for ${shortMoney(plan.tciCost)}, for the better bank rate. “Making the deposit” below says when to buy it, and whether to keep it.`));
      if (plan.deposit > 0) lines.push(h('li', {}, h('strong', {}, `Bank ${shortMoney(plan.deposit)} `), `for ${longest.days} days at ${rate(planApr)} a year: ${shortMoney((plan.deposit * planApr * longest.days) / 365)} profit when it ends.`));
      for (const item of plan.purchases) {
        lines.push(h('li', {}, h('strong', {}, `Buy ${number(item.shares)} ${item.stock.acronym} `),
          `for ${shortMoney(item.cost)}, to reach ${item.target} block${item.target === 1 ? '' : 's'}: ${shortMoney(item.income)} a year (${rate(item.rate)}).`));
      }
      if (plan.spare >= 1) lines.push(h('li', {}, `${shortMoney(plan.spare)} left over. It does not reach another block${bankRoom ? '' : ', and the bank is in use'}.`));
      return lines;
    }

    const nextDeposit = (capital, start) => depositPlan({ settings, stocks, tci, terms, limit, capital, start, now });
    const held = stocks.filter((stock) => stock.frequency > 0 && blocksOwned(stock.requirement, stock.shares) > 0)
      .map((stock) => ({ ...stock, keeps: holdReturn(stock, SHARE_SALE_FEE) }))
      .sort((a, b) => (a.keeps ?? Infinity) - (b.keeps ?? Infinity));

    /** The best plan for an amount of cash, selling shares if that clearly helps, as page content. */
    function describeBest(capital, bankRoom, later = false) {
      // Payout progress is only known for today, so a later date is judged without it.
      const known = later ? stocks.map((stock) => ({ ...stock, progress: undefined, available: undefined })) : stocks;
      const search = (fillBank) => bestSwap({ ...situation, fillBank, stocks: known, tci: known.find((stock) => stock.acronym === 'TCI'), capital, bankRoom, saleFee: SHARE_SALE_FEE, minGain: SWAP_MIN_GAIN, extraSaleGain: SWAP_EXTRA_SALE_GAIN });
      const result = search(settings.fillBank);
      const { base, swap, runnerUp } = result;
      const close = settings.fillBank && bankRoom > 0 ? nearMiss({ full: result, free: search(false), capital, bankRoom, within: NEAR_MISS }) : null;
      const keeping = base.income
        ? [h('ul', { className: 'plan' }, planLines(base, bankRoom)), h('p', {}, h('strong', {}, `${shortMoney(base.income)} a year, or ${rate(base.rate)}.`))]
        : [h('p', {}, `${shortMoney(capital)} is not enough for another block${bankRoom ? '' : ', and the bank is in use'}.`)];
      return h('div', {},
        swap ? [
          h('h3', {}, 'Best plan: sell some shares'),
          h('ul', { className: 'plan' },
            swap.sales.map((sale) => h('li', {}, h('strong', {}, `Sell ${number(sale.shares)} ${sale.stock.acronym} `),
              `for ${shortMoney(sale.proceeds)} after the fee, keeping ${sale.keep} block${sale.keep === 1 ? '' : 's'}. You give up ${shortMoney(sale.incomeLost)} a year.`,
              sale.stock.available && ' A payout is ready: collect it first.',
              !sale.stock.available && sale.stock.progress > 0 && ` Next payout is in ${Math.max(0, sale.stock.frequency - sale.stock.progress)} days, and selling before then probably loses it.`)),
            planLines(swap.plan, bankRoom)),
          h('p', {}, h('strong', {}, `${shortMoney(yearlyIncome(result))} a year after what you give up. `),
            `That is ${shortMoney(swap.gain)} more than not selling, for about ${shortMoney(swap.oneOff)} in ${later ? 'fees. Check payout dates again before selling' : 'fees and part-earned payouts'}.`),
          runnerUp && h('p', { className: 'muted' }, `Next best: sell ${runnerUp.sales.map((sale) => `${number(sale.shares)} ${sale.stock.acronym}`).join(' and ')}, buy ${runnerUp.plan.purchases.map((item) => item.stock.acronym).join(' and ') || 'nothing'}, for ${shortMoney(runnerUp.gain)} more than not selling.`),
          h('h3', {}, 'If you would rather not sell'),
          ...keeping,
        ] : [...keeping, held.length > 0 && h('p', {}, `With ${shortMoney(capital)} to work with, selling shares would not clearly beat this.`)],
        close && describeClose(close, later),
        (base.income > 0 || swap) && h('p', { className: 'muted small' }, `Assumes prices, payouts and bank rates stay as they are, and that you renew the deposit each time. Share prices could gain or lose more than the payouts. Selling shares costs ${SHARE_SALE_FEE * 100}%.`));
    }

    /** A better plan that keeping the bank full only just rules out. */
    function describeClose({ short, extra, plan, swap }, later) {
      const list = (names) => names.join(' and ');
      const action = `${swap ? `sell ${list(swap.sales.map((sale) => `${number(sale.shares)} ${sale.stock.acronym}`))} and ` : ''}buy ${list(plan.purchases.map((item) => `${number(item.shares)} ${item.stock.acronym}`))}`;
      const until = later ? Math.min(finish?.end ?? settings.deposit.until, settings.deposit.until) : now;
      const payouts = held.reduce((sum, stock) => sum + ((stock.value ?? 0) * blocksOwned(stock.requirement, stock.shares) * (until - now)) / 86400 / stock.frequency, 0);
      return h('div', {}, h('h3', {}, `Better still, with ${shortMoney(short)} more`),
        h('p', {}, `With that much extra cash you could keep the bank full and ${action}. `,
          later && payouts > 0 && (payouts >= short
            ? h('strong', { className: 'good' }, `Your stock payouts should bring in about ${shortMoney(payouts)} by then, which covers it if you save them.`)
            : `Your stock payouts should bring in about ${shortMoney(payouts)} of it by then.`)),
        h('p', { className: 'muted' }, `Taking the ${shortMoney(short)} out of the bank deposit instead would still earn about ${shortMoney(extra)} a year more than keeping it full.`));
    }

    const merit = nextMerit({
      deposit: settings.bankBusy ? limit : Math.min(settings.cash, limit),
      baseApr, merits: settings.merits, hasTci: ownsTci, rules: BANK_RULES,
    });
    const tciGain = limit * (bankApr(baseApr, settings.merits, true, BANK_RULES) - bankApr(baseApr, settings.merits, false, BANK_RULES));
    const tciCost = tci ? tci.requirement * tci.price : 0;

    function describeRig() {
      const { rig, deposit } = settings;
      return h('section', { className: 'panel' },
        h('h2', {}, `Your ${rig.rating}-star oil rig`),
        h('p', {}, rig.limitBoost
          ? `Your bank limit is ${shortMoney(limit)}. Players report you must still work there when you make the deposit.`
          : `Your bank limit is ${shortMoney(limit)}. It rises by half at 10 stars.`),
        !rig.cost && h('p', {}, 'Shortening a deposit with job points starts at 5 stars.'),
        finish && h('div', {},
          h('p', {}, endsToday
            ? [h('strong', { className: 'good' }, 'You can end your deposit right now '), `with ${number(finish.pointsNow)} of your ${number(rig.points)} job points.`]
            : [h('strong', {}, `Job points can end your deposit about ${early(deposit.until - finish.end)} early. `),
              `Your ${number(finish.pointsNow)} points take ${early(deposit.until - finish.endIfSpentNow)} off now. The rest comes from spending every point you earn from today on it too.`]),
          h('dl', { className: 'facts' },
            h('div', {}, h('dt', {}, 'Deposit ends, using no points'), h('dd', {}, when(deposit.until))),
            !endsToday && h('div', {}, h('dt', {}, 'Deposit ends, using every point'), h('dd', { className: 'good' }, when(finish.end)))),
          h('p', {}, `${rig.cost} points take ${rig.hours} hour${rig.hours === 1 ? '' : 's'} off, and you earn about ${rig.rating} points a day. On this deposit each point is worth about ${shortMoney(pointWorth(deposit.principal, apr, rig))}, if you reinvest straight away.`),
          h('p', { className: 'muted small' }, endsToday
            ? 'Ending early still pays the full profit.'
            : 'Ending early still pays the full profit. You can save your points and spend them all at the end: it finishes on about the same day as spending them daily.')));
    }

    const paying = stocks.filter((stock) => stock.frequency > 0).map((stock) => {
      const owned = blocksOwned(stock.requirement, stock.shares);
      return { ...stock, owned, next: blockOption({ ...stock, value: stock.value ?? 0 }, owned + 1) };
    }).sort((a, b) => (b.value === null ? -1 : b.next.rate) - (a.value === null ? -1 : a.next.rate));
    const passive = stocks.filter((stock) => stock.frequency === 0);
    const sharesInput = (stock) => amountInput({
      value: stock.shares || null, label: `${stock.acronym} shares you own`, className: 'short', placeholder: '0', blank: 0,
      onvalue: (shares) => {
        // Payout progress and cost loaded from Torn no longer match shares typed in by hand.
        const holdings = { ...settings.holdings };
        delete holdings[stock.id];
        update({ shares: { ...settings.shares, [stock.id]: shares }, holdings });
      },
    });

    fill(output,
      h('section', { className: 'panel' },
        h('h2', {}, 'Best use of your cash now'),
        settings.cash ? describeBest(settings.cash, settings.bankBusy ? 0 : limit)
          : h('p', { className: 'muted' }, 'Enter your cash above to get a plan.'),
        settings.cash > 0 && !settings.bankBusy && nextDeposit(settings.cash, now)),
      settings.deposit ? h('section', { className: 'panel' },
        h('h2', {}, depositHeading),
        h('p', { className: 'muted' }, `Uses the ${shortMoney(settings.deposit.payout)} it pays back plus your cash, at today's prices and rates.`),
        describeBest(settings.cash + settings.deposit.payout, limit, true),
        h('p', { className: 'muted' }, 'Follow this or the plan above for now, not both: selling now changes what is best later.'),
        nextDeposit(settings.cash + settings.deposit.payout, endsToday ? now : Math.min(finish?.end ?? Infinity, settings.deposit.until))) : '',
      settings.rig ? describeRig() : '',
      held.length ? h('section', { className: 'panel' },
        h('h2', {}, 'What your blocks earn, weakest first'),
        table([
          { label: 'Stock', cell: (stock) => h('span', { title: stock.name }, stock.acronym) },
          { label: 'Blocks', num: true, cell: (stock) => String(blocksOwned(stock.requirement, stock.shares)) },
          { label: 'Worth now', num: true, cell: (stock) => shortMoney(stock.shares * stock.price) },
          { label: 'Since you bought', num: true, cell: (stock) => (stock.paid ? percent((stock.shares * stock.price) / stock.paid - 1) : 'Unknown') },
          { label: 'Next payout', num: true, cell: (stock) => (stock.available ? 'Ready to collect' : stock.progress === undefined ? 'Unknown' : `${Math.max(0, stock.frequency - stock.progress)} days`) },
          { label: 'Last block returns', num: true, cell: (stock) => (stock.keeps === null ? 'Not valued' : rate(stock.keeps)) },
        ], held),
        h('p', { className: 'muted small' }, `The plans above compare yearly income only and cannot tell whether a share price will rise or fall. A sale is suggested only if it earns back its costs within a year and is still ${SWAP_MIN_GAIN * 100}% ahead. It looks at selling from one or two stocks, and never suggests selling perk stocks or payouts you have not valued.`)) : '',
      h('section', { className: 'panel' },
        h('h2', {}, 'Bank'),
        oddRate && h('p', { className: 'bad' }, `Torn lists a best rate of ${rate(baseApr)}, outside the range expected before merits. It may already include them, so treat these figures with care.`),
        table([
          { label: 'Term', cell: (term) => `${term.days} days` },
          { label: 'Listed yearly rate', num: true, cell: (term) => rate(term.baseApr) },
          { label: `With your ${settings.merits} merit${settings.merits === 1 ? '' : 's'}${ownsTci ? ' and TCI' : ''}`, num: true, cell: (term) => rate(bankApr(term.baseApr, settings.merits, ownsTci, BANK_RULES)) },
          { label: `Profit on ${shortMoney(limit)}`, num: true, cell: (term) => shortMoney((limit * bankApr(term.baseApr, settings.merits, ownsTci, BANK_RULES) * term.days) / 365) },
        ], terms),
        h('h3', {}, 'Is another bank merit worth it?'),
        h('p', {}, merit
          ? (merit.gain > 0
            ? `Level ${merit.level} costs ${merit.cost} merit${merit.cost === 1 ? '' : 's'} and adds about ${shortMoney(merit.gain)} a year on ${settings.bankBusy ? 'a full deposit' : 'the cash you entered'}, or ${shortMoney(merit.gainPerMerit)} for each merit spent. Compare that with what those merits would do elsewhere.`
            : 'Bank merits earn nothing until you have money to deposit.')
          : 'You already have all 10.'),
        tci && !ownsTci && settings.bankBusy && !settings.deposit && h('div', {},
          h('h3', {}, 'Is TCI worth it?'),
          h('p', {}, `On a full ${shortMoney(limit)} deposit it adds about ${shortMoney(tciGain)} a year for ${shortMoney(tciCost)} of shares: a ${rate(tciGain / tciCost)} return.`)),
        h('p', {}, h('button', { onclick: (event) => {
          saveSettings({ ...loadSettings(), hurdleApr: apr });
          event.currentTarget.textContent = 'Saved for Seasonal flips';
          event.currentTarget.disabled = true;
        } }, `Make flips beat ${rate(apr)} a year`)),
        h('p', { className: 'muted small' }, 'Assumed from player sources, not stated by Torn: each merit adds 5% of the listed rate, TCI multiplies the result by 1.1, and deposits stop at $2b, or $3b in a 10-star oil rig.')),
      h('section', { className: 'panel' },
        h('h2', {}, 'Stocks that pay'),
        h('p', { className: 'muted small' }, `Return is for the next block you could buy. Each extra block costs twice the last for the same payout. Items are valued at market price less your ${SALE_FEES[settings.saleVenue].label.toLowerCase()} sale fee. If Torn's payout has no market price, enter what it is worth to you.`),
        table([
          { label: 'Stock', cell: (stock) => h('span', { title: stock.name }, stock.acronym) },
          { label: 'Pays', cell: (stock) => `${stock.description}, every ${stock.frequency} days` },
          { label: 'Payout value', num: true, cell: (stock) => (
            stock.payout.type === 'cash' || (stock.value !== null && settings.payoutValues[stock.id] === undefined)
              ? money(Math.round(stock.value))
              : amountInput({
                value: settings.payoutValues[stock.id], label: `Your value for one ${stock.acronym} payout`, className: 'short', placeholder: 'Your value', blank: undefined,
                onvalue: (value) => {
                  const payoutValues = { ...settings.payoutValues };
                  if (value === undefined) delete payoutValues[stock.id];
                  else payoutValues[stock.id] = value;
                  update({ payoutValues });
                },
              })) },
          { label: 'Shares you own', num: true, cell: sharesInput },
          { label: 'Blocks', num: true, cell: (stock) => String(stock.owned) },
          { label: 'Next block costs', num: true, cell: (stock) => shortMoney(stock.next.cost) },
          { label: 'Yearly return', num: true, cell: (stock) => (stock.value === null ? 'Not valued' : h('span', { className: stock.next.rate > apr ? 'good' : '' }, rate(stock.next.rate))) },
        ], paying),
        h('h3', {}, 'Stocks with a perk instead'),
        h('p', { className: 'muted small' }, 'These have no payout to value, so apart from TCI the plan ignores them.'),
        table([
          { label: 'Stock', cell: (stock) => h('span', { title: stock.name }, stock.acronym) },
          { label: 'Perk', cell: (stock) => stock.description },
          { label: 'Shares you own', num: true, cell: sharesInput },
          { label: 'Block costs', num: true, cell: (stock) => shortMoney(stock.requirement * stock.price) },
        ], passive)));
  }

  page.append(
    h('p', { className: 'muted' }, 'Where new cash earns the most over a year.'),
    position, output);
  drawPosition();
  drawResults();
  if (settings.autoFill) fillIn();
}
