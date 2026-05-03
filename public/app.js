// ─── Config ───────────────────────────────────────────────────────────────

const JUPITER_REFERRAL = 'Ht3Ak1r9L7zWVFUPdhgHdYxgdvatApZdwBX6b3b4ue6w';
const TIP_WALLET       = 'BBek3rSBBaqDST5BvdmcVXdoxFtDqkvgmRBnEExMrbEK';

// ─── Analytics ────────────────────────────────────────────────────────────

console.log('DustBuster v1.0 — privacy-respecting analytics enabled');

function track(eventName, props) {
  if (typeof window.va === 'function') {
    window.va('event', { name: eventName, ...(props ? { data: props } : {}) });
  }
}

// ─── DOM refs ────────────────────────────────────────────────────────────

const input     = document.getElementById('wallet-input');
const scanBtn   = document.getElementById('scan-btn');
const whaleBtn  = document.getElementById('whale-btn');
const spinner   = document.getElementById('spinner');
const errorBox  = document.getElementById('error-box');
const results   = document.getElementById('results');

const WHALE = 'FxteHmLwG9nk1eL4pjNve3Eub2goGkkz6g6TbvdmW46a';

// ─── Events ───────────────────────────────────────────────────────────────

scanBtn.addEventListener('click', runScan);
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') runScan(); });
whaleBtn.addEventListener('click', () => { track('whale_demo'); input.value = WHALE; runScan(); });

// ─── Network ──────────────────────────────────────────────────────────────

async function runScan() {
  const address = input.value.trim();
  if (!address) return;

  track('scan', { walletLength: address.length });
  setLoading(true);
  hideError();
  results.classList.remove('visible');

  try {
    const res  = await fetch(`/api/scan?address=${encodeURIComponent(address)}`);
    const data = await res.json();
    if (!res.ok) { showError(data.error || 'Something went wrong.'); return; }
    renderResults(data);
  } catch {
    showError('Network error — make sure the server is running.');
  } finally {
    setLoading(false);
  }
}

// ─── Formatters ───────────────────────────────────────────────────────────

function formatUsd(n, decimals = 2) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}

function formatSol(n, decimals = 6) {
  return n.toFixed(decimals).replace(/\.?0+$/, '');
}

function shortAddr(addr) {
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

function formatAge(daysInactive, lastActivityMs) {
  if (lastActivityMs == null) return '—';
  if (daysInactive === 0)     return 'Today';
  if (daysInactive < 30)      return `${daysInactive}d ago`;
  if (daysInactive < 365)     return `${Math.floor(daysInactive / 30)}mo ago`;
  const yrs = Math.floor(daysInactive / 365);
  return `${yrs}yr${yrs > 1 ? 's' : ''} ago`;
}

function formatBalance(amount, decimals) {
  const maxDec = Math.min(decimals ?? 6, amount < 1 ? 6 : 4);
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0, maximumFractionDigits: maxDec,
  }).format(amount);
}

// ─── Count-up animation ───────────────────────────────────────────────────

function animateCount(el, targetUsd, duration = 900) {
  const start    = Date.now();
  const startVal = 0;

  function tick() {
    const elapsed  = Date.now() - start;
    const progress = Math.min(elapsed / duration, 1);
    // ease-out cubic
    const eased    = 1 - Math.pow(1 - progress, 3);
    const current  = startVal + (targetUsd - startVal) * eased;
    el.textContent = formatUsd(current, 0);
    if (progress < 1) requestAnimationFrame(tick);
    else el.textContent = formatUsd(targetUsd, 0);
  }
  requestAnimationFrame(tick);
}

// ─── Master render ────────────────────────────────────────────────────────

function renderResults(data) {
  renderFoundBanner(data);
  renderSolCard(data);
  renderTokensCard(data);
  renderStakedCard(data);
  renderLiquidStakingCard(data);
  renderLPCard(data);
  renderCloseableCard(data);
  renderTokenTable(data);
  renderLiquidStakingTable(data);
  renderLPTable(data);
  renderNativeStakeTable(data);
  renderActions(data);
  renderShare(data);
  results.classList.add('visible');
}

// ─── Found banner ─────────────────────────────────────────────────────────

function renderFoundBanner(data) {
  const amountEl = document.getElementById('found-amount');
  const subEl    = document.getElementById('found-sub');
  const msgEl    = document.getElementById('wallet-msg');

  if (data.totalFoundUsd != null) {
    amountEl.textContent = formatUsd(data.totalFoundUsd, 0);
    animateCount(amountEl, data.totalFoundUsd);

    const parts = [];
    if (data.solUsd)                             parts.push(`${formatUsd(data.solUsd)} SOL`);
    if (data.stakeUsd > 0)                       parts.push(`${formatUsd(data.stakeUsd)} staked`);
    if (data.totalTokenUsd > 0)                  parts.push(`${formatUsd(data.totalTokenUsd)} tokens`);
    if (data.closeableSummary?.totalRentUsd > 0) parts.push(`${formatUsd(data.closeableSummary.totalRentUsd)} rent`);
    subEl.textContent = parts.join(' · ');

    const usd = data.totalFoundUsd;
    if (usd >= 10_000) {
      msgEl.className = 'wallet-msg msg-whale';
      msgEl.textContent = '🐋 Whale wallet detected!';
    } else if (usd >= 5) {
      msgEl.className = 'wallet-msg msg-celebrate';
      msgEl.textContent = '🎉 Nice find!';
    } else if (usd < 1) {
      msgEl.className = 'wallet-msg msg-neutral';
      msgEl.textContent = 'Try with an active DeFi wallet to see bigger results.';
    } else {
      msgEl.className = 'wallet-msg';
      msgEl.textContent = '';
    }
  } else {
    amountEl.textContent = `${data.solBalance.toFixed(4)} SOL`;
    subEl.textContent    = 'USD pricing temporarily unavailable';
    msgEl.textContent    = '';
  }
}

// ─── SOL card ─────────────────────────────────────────────────────────────

function renderSolCard(data) {
  const amountEl = document.getElementById('sol-amount');
  const usdEl    = document.getElementById('sol-usd');

  amountEl.textContent = `${formatSol(data.solBalance, 4)} SOL`;

  if (data.pricingAvailable) {
    usdEl.innerHTML = `${formatUsd(data.solUsd)}<br><span style="font-size:0.7rem">@ ${formatUsd(data.solPrice)} / SOL</span>`;
  } else {
    usdEl.textContent = 'Pricing unavailable';
  }
}

// ─── Staked SOL card ──────────────────────────────────────────────────────

function renderStakedCard(data) {
  const card = document.getElementById('staked-card');
  const stakes = data.nativeStake || [];
  if (stakes.length === 0) { card.style.display = 'none'; return; }

  card.style.display = 'block';
  document.getElementById('staked-amount').textContent = `${formatSol(data.totalStakedSol, 4)} SOL`;
  const usdStr = data.stakeUsd != null ? formatUsd(data.stakeUsd) : '';
  document.getElementById('staked-sub').textContent =
    `${stakes.length} account${stakes.length !== 1 ? 's' : ''}${usdStr ? ' · ' + usdStr : ''}`;
}

// ─── Tokens card ──────────────────────────────────────────────────────────

function renderTokensCard(data) {
  const tokens = data.tokens || [];
  const count  = tokens.length;
  document.getElementById('tokens-count').textContent = `${count} token${count !== 1 ? 's' : ''}`;
  document.getElementById('tokens-usd').textContent = count > 0 && data.totalTokenUsd
    ? formatUsd(data.totalTokenUsd)
    : count === 0 ? 'None found' : '';
}

// ─── Liquid staking card ──────────────────────────────────────────────────

function renderLiquidStakingCard(data) {
  const card = document.getElementById('ls-card');
  const lst  = data.liquidStakingTokens || [];
  if (lst.length === 0) { card.style.display = 'none'; return; }
  card.style.display = 'block';
  const totalUsd = lst.reduce((s, t) => s + (t.valueUsd || 0), 0);
  document.getElementById('ls-count').textContent = `${lst.length} token${lst.length !== 1 ? 's' : ''}`;
  document.getElementById('ls-usd').textContent   = totalUsd > 0 ? formatUsd(totalUsd) : '';
}

// ─── LP card ──────────────────────────────────────────────────────────────

function renderLPCard(data) {
  const card = document.getElementById('lp-card');
  const lp   = data.lpTokens || [];
  if (lp.length === 0) { card.style.display = 'none'; return; }
  card.style.display = 'block';
  const totalUsd = lp.reduce((s, t) => s + (t.valueUsd || 0), 0);
  document.getElementById('lp-count').textContent = `${lp.length} position${lp.length !== 1 ? 's' : ''}`;
  document.getElementById('lp-usd').textContent   = totalUsd > 0 ? formatUsd(totalUsd) : '';
}

// ─── Token table ──────────────────────────────────────────────────────────

function renderTokenTable(data) {
  const tokens    = data.tokens || [];
  const sectionEl = document.getElementById('token-section');
  const tbodyEl   = document.getElementById('token-rows');
  const emptyEl   = document.getElementById('tokens-empty');
  const summaryEl = document.getElementById('tokens-summary');
  const tableEl   = document.getElementById('token-table');

  if (tokens.length === 0) {
    tableEl.style.display = 'none';
    emptyEl.style.display = 'block';
    summaryEl.textContent = '';
    return;
  }

  tableEl.style.display = 'table';
  emptyEl.style.display = 'none';
  summaryEl.textContent = `${tokens.length} token${tokens.length !== 1 ? 's' : ''} · ${formatUsd(data.totalTokenUsd || 0)}`;

  tbodyEl.innerHTML = '';
  for (const t of tokens) {
    const tr       = document.createElement('tr');
    const highVal  = t.valueUsd >= 10;
    if (highVal) tr.classList.add('high-value');

    const symbol  = t.symbol || '—';
    const name    = t.name   || 'Unknown Token';
    const balance = formatBalance(t.balance, t.decimals);
    const usdVal  = t.valueUsd > 0 ? formatUsd(t.valueUsd) : `<span class="dim">< $0.01</span>`;

    // Jupiter swap link for tokens $0.01–$5
    const swapLink = (t.valueUsd > 0 && t.valueUsd <= 5)
      ? `<a href="https://jup.ag/swap/${esc(t.mint)}-SOL?referrer=${JUPITER_REFERRAL}&feeBps=50" target="_blank" rel="noopener" class="jupiter-link">💱 Swap</a>`
      : '';

    tr.innerHTML = `
      <td><span class="token-symbol">${esc(symbol)}</span></td>
      <td class="token-name">${esc(name)}</td>
      <td class="right">${esc(balance)}</td>
      <td class="right">${usdVal} ${swapLink}</td>`;
    tbodyEl.appendChild(tr);
  }
}

// ─── Liquid staking table ─────────────────────────────────────────────────

function renderLiquidStakingTable(data) {
  const lst     = data.liquidStakingTokens || [];
  const section = document.getElementById('ls-section');
  if (lst.length === 0) { section.style.display = 'none'; return; }
  section.style.display = 'block';

  const tbody = document.getElementById('ls-rows');
  tbody.innerHTML = '';
  for (const t of lst) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><span class="token-symbol">${esc(t.symbol || '—')}</span></td>
      <td>${esc(t.platform || '—')}</td>
      <td class="right">${esc(formatBalance(t.balance, t.decimals))}</td>
      <td class="right">${t.valueUsd > 0 ? formatUsd(t.valueUsd) : '<span class="dim">—</span>'}</td>
      <td><a href="${esc(t.manageUrl || '#')}" target="_blank" rel="noopener" class="platform-link">Manage →</a></td>`;
    tbody.appendChild(tr);
  }
}

// ─── LP table ─────────────────────────────────────────────────────────────

function renderLPTable(data) {
  const lp      = data.lpTokens || [];
  const section = document.getElementById('lp-section');
  if (lp.length === 0) { section.style.display = 'none'; return; }
  section.style.display = 'block';

  const tbody = document.getElementById('lp-rows');
  tbody.innerHTML = '';
  for (const t of lp) {
    const symbol = t.symbol || '—';
    const name   = t.name   || 'LP Token';

    // Guess DEX from symbol/name
    const n = (name || '').toLowerCase();
    let dexUrl = 'https://raydium.io/portfolio/';
    let dexName = 'Raydium';
    if (n.includes('orca') || n.includes('whirl')) { dexUrl = 'https://www.orca.so/'; dexName = 'Orca'; }
    else if (n.includes('meteora'))                 { dexUrl = 'https://app.meteora.ag/'; dexName = 'Meteora'; }

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><span class="token-symbol">${esc(symbol)}</span></td>
      <td class="token-name">${esc(name)}</td>
      <td class="right">${esc(formatBalance(t.balance, t.decimals))}</td>
      <td class="right">${t.valueUsd > 0 ? formatUsd(t.valueUsd) : '<span class="dim">—</span>'}</td>
      <td><a href="${esc(dexUrl)}" target="_blank" rel="noopener" class="platform-link">View on ${esc(dexName)} →</a></td>`;
    tbody.appendChild(tr);
  }
}

// ─── Native stake table ───────────────────────────────────────────────────

function renderNativeStakeTable(data) {
  const stakes  = data.nativeStake || [];
  const section = document.getElementById('stake-section');
  if (stakes.length === 0) { section.style.display = 'none'; return; }
  section.style.display = 'block';

  const tbody = document.getElementById('stake-rows');
  tbody.innerHTML = '';
  for (const s of stakes) {
    const statusClass = `stake-${s.status || 'inactive'}`;
    const validatorDisplay = s.validator
      ? `<a href="https://solanabeach.io/validator/${esc(s.validator)}" target="_blank" rel="noopener" style="color:var(--accent);font-family:monospace;font-size:0.78rem">${shortAddr(s.validator)}</a>`
      : '<span class="dim">—</span>';

    const solUsd = data.solPrice != null
      ? ` <span style="color:var(--text-dim);font-size:0.76rem">(${formatUsd(s.sol * data.solPrice)})</span>`
      : '';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="addr-cell">
        <span class="addr-short">${esc(shortAddr(s.accountAddress))}</span>
        <button class="copy-btn" data-addr="${esc(s.accountAddress)}" title="Copy address">⧉</button>
      </td>
      <td>${validatorDisplay}</td>
      <td class="right"><span style="font-weight:700">${formatSol(s.sol, 4)}</span>${solUsd}</td>
      <td><span class="stake-status ${statusClass}">${esc(s.status || 'unknown')}</span></td>
      <td><a href="https://solanabeach.io/address/${esc(s.accountAddress)}" target="_blank" rel="noopener" class="platform-link">View →</a></td>`;
    tbody.appendChild(tr);
  }
}

// ─── Closeable accounts section ───────────────────────────────────────────

const CATEGORY_META = {
  empty:     { label: 'Empty Token Accounts',     badge: 'badge-empty',     desc: 'Zero balance — safe to close' },
  dust:      { label: 'Dust Accounts',            badge: 'badge-dust',      desc: 'Under $0.01 value — not worth keeping' },
  duplicate: { label: 'Duplicate Token Accounts', badge: 'badge-duplicate', desc: 'Multiple accounts for same token — keep one' },
};

function renderCloseableSection(data) {
  const summary  = data.closeableSummary || {};
  const cats     = data.closeableByCategory || {};
  const total    = summary.totalCount || 0;
  const noneEl   = document.getElementById('closeable-none');
  const richEl   = document.getElementById('closeable-rich');
  const topSum   = document.getElementById('closeable-top-summary');

  if (total === 0) {
    noneEl.style.display = 'block';
    richEl.style.display = 'none';
    topSum.textContent   = '';
    return;
  }

  noneEl.style.display = 'none';
  richEl.style.display = 'block';
  topSum.textContent   = summary.totalRentUsd != null
    ? `${total} accounts · ${formatUsd(summary.totalRentUsd)} recoverable`
    : `${total} accounts · ${formatSol(summary.totalRentSol, 4)} SOL recoverable`;

  document.getElementById('rent-count').textContent = total;
  document.getElementById('rent-sol').textContent   = formatSol(summary.totalRentSol, 6) + ' SOL';
  document.getElementById('rent-usd').textContent   = summary.totalRentUsd != null ? formatUsd(summary.totalRentUsd) : '—';
  document.getElementById('rent-fee').textContent   = summary.estCloseFeeUsd != null
    ? `~${formatUsd(summary.estCloseFeeUsd)}`
    : `~${formatSol(summary.estCloseFeeSOl)} SOL`;

  const pct = summary.percentOfAccounts || 0;
  document.getElementById('progress-text').textContent = `${total} of ${summary.totalAccountCount} token accounts closeable`;
  document.getElementById('progress-pct').textContent  = `${pct}%`;
  document.getElementById('progress-bar').style.width  = `${Math.min(pct, 100)}%`;

  const catsEl = document.getElementById('closeable-categories');
  catsEl.innerHTML = '';
  for (const [key, items] of Object.entries(cats)) {
    if (!items || items.length === 0) continue;
    catsEl.appendChild(buildCategoryGroup(CATEGORY_META[key], items, summary.totalRentUsd != null));
  }
}

function buildCategoryGroup(meta, items, hasPricing) {
  const totalRent    = items.reduce((s, i) => s + i.recoverableRentSol, 0);
  const totalRentUsd = hasPricing && items[0]?.recoverableRentUsd != null
    ? items.reduce((s, i) => s + (i.recoverableRentUsd || 0), 0)
    : null;
  const rentLabel = totalRentUsd != null ? formatUsd(totalRentUsd) : `${formatSol(totalRent, 4)} SOL`;

  const el = document.createElement('details');
  el.className = 'closeable-group';

  const sum = document.createElement('summary');
  sum.innerHTML = `
    <span class="badge ${meta.badge}">${esc(meta.label)}</span>
    <span class="group-count">${items.length} account${items.length !== 1 ? 's' : ''}</span>
    <span class="group-rent">${rentLabel}</span>`;
  el.appendChild(sum);

  const desc = document.createElement('p');
  desc.className = 'group-desc';
  desc.textContent = meta.desc;
  el.appendChild(desc);

  const table = document.createElement('table');
  table.className = 'closeable-table';
  table.innerHTML = `<thead><tr>
    <th>Token</th><th>Address</th><th>Last Activity</th>
    <th class="right">Recoverable</th><th class="right">Reason</th>
  </tr></thead>`;

  const tbody = document.createElement('tbody');
  for (const item of items) {
    const tr      = document.createElement('tr');
    const age     = formatAge(item.daysInactive, item.lastActivityMs);
    const rentStr = item.recoverableRentUsd != null
      ? formatUsd(item.recoverableRentUsd)
      : `${formatSol(item.recoverableRentSol, 4)} SOL`;

    tr.innerHTML = `
      <td>
        <span class="token-symbol">${esc(item.symbol || '?')}</span>
        <span class="token-name-small">${esc(item.name || 'Unknown')}</span>
      </td>
      <td class="addr-cell">
        <span class="addr-short">${esc(shortAddr(item.accountAddress))}</span>
        <button class="copy-btn" data-addr="${esc(item.accountAddress)}" title="Copy address">⧉</button>
      </td>
      <td class="age-cell ${item.daysInactive != null && item.daysInactive > 90 ? 'stale' : ''}">${esc(age)}</td>
      <td class="right rent-cell">${rentStr}</td>
      <td class="right"><span class="reason-tag">${esc(item.reasonLabel)}</span></td>`;
    tbody.appendChild(tr);
  }

  table.appendChild(tbody);
  el.appendChild(table);
  return el;
}

// ─── Recommended Actions ──────────────────────────────────────────────────

function renderActions(data) {
  const section  = document.getElementById('actions-section');
  const listEl   = document.getElementById('actions-list');
  const actions  = [];

  // Closeable rent → Sol Incinerator
  const closeTotal = data.closeableSummary?.totalCount || 0;
  if (closeTotal > 0) {
    const val = data.closeableSummary.totalRentUsd != null
      ? formatUsd(data.closeableSummary.totalRentUsd)
      : `${formatSol(data.closeableSummary.totalRentSol, 4)} SOL`;
    actions.push({
      icon: '🚀',
      title: `Close ${closeTotal} token account${closeTotal !== 1 ? 's' : ''}`,
      desc: 'Recover locked rent from empty/dust/duplicate accounts',
      value: val,
      label: 'Sol Incinerator →',
      href: 'https://sol-incinerator.com',
      style: 'orange',
    });
  }

  // Dust tokens → Jupiter
  const dustSwappable = (data.tokens || []).filter(t => t.valueUsd > 0 && t.valueUsd <= 5);
  if (dustSwappable.length > 0) {
    const total = dustSwappable.reduce((s, t) => s + t.valueUsd, 0);
    actions.push({
      icon: '💱',
      title: `Swap ${dustSwappable.length} small-value token${dustSwappable.length !== 1 ? 's' : ''} for SOL`,
      desc: 'Tokens worth $0.01–$5 — swap via Jupiter',
      value: formatUsd(total),
      label: 'Jupiter →',
      href: `https://jup.ag/swap/${esc(dustSwappable[0].mint)}-SOL?referrer=${JUPITER_REFERRAL}&feeBps=50`,
      style: 'green',
    });
  }

  // Liquid staking → manage
  const lst = data.liquidStakingTokens || [];
  if (lst.length > 0) {
    const total = lst.reduce((s, t) => s + (t.valueUsd || 0), 0);
    actions.push({
      icon: '💧',
      title: `Manage ${lst.length} liquid staking position${lst.length !== 1 ? 's' : ''}`,
      desc: 'Unstake or compound via the native platform',
      value: total > 0 ? formatUsd(total) : '',
      label: 'Manage →',
      href: lst[0].manageUrl || 'https://marinade.finance',
      style: 'blue',
    });
  }

  // LP positions → DEX
  const lp = data.lpTokens || [];
  if (lp.length > 0) {
    const total = lp.reduce((s, t) => s + (t.valueUsd || 0), 0);
    actions.push({
      icon: '🌊',
      title: `Review ${lp.length} LP position${lp.length !== 1 ? 's' : ''}`,
      desc: 'Withdraw or manage liquidity on the DEX',
      value: total > 0 ? formatUsd(total) : '',
      label: 'Raydium Portfolio →',
      href: 'https://raydium.io/portfolio/',
      style: 'blue',
    });
  }

  // Native stake → Solana Beach
  const stakes = data.nativeStake || [];
  if (stakes.length > 0) {
    const val = data.stakeUsd != null ? formatUsd(data.stakeUsd) : `${formatSol(data.totalStakedSol, 4)} SOL`;
    actions.push({
      icon: '🔒',
      title: `${stakes.length} native stake account${stakes.length !== 1 ? 's' : ''}`,
      desc: 'Manage delegations on Solana Beach or Phantom',
      value: val,
      label: 'Solana Beach →',
      href: `https://solanabeach.io/address/${esc(data.address)}`,
      style: 'blue',
    });
  }

  if (actions.length === 0) {
    section.style.display = 'none';
    return;
  }

  section.style.display = 'block';
  listEl.innerHTML = '';

  for (const a of actions) {
    const item = document.createElement('div');
    item.className = 'action-item';
    item.innerHTML = `
      <div class="action-left">
        <div class="action-icon">${a.icon}</div>
        <div class="action-text">
          <div class="action-title">${esc(a.title)}</div>
          <div class="action-desc">${esc(a.desc)}</div>
        </div>
      </div>
      ${a.value ? `<div class="action-value">${esc(a.value)}</div>` : ''}
      <a href="${a.href}" target="_blank" rel="noopener" class="action-btn action-btn-${a.style}">${a.label}</a>`;
    listEl.appendChild(item);
  }
}

// ─── Share section ────────────────────────────────────────────────────────

function renderShare(data) {
  const section = document.getElementById('share-section');
  section.style.display = 'block';

  const total = data.totalFoundUsd != null ? formatUsd(data.totalFoundUsd, 0) : `${data.solBalance.toFixed(2)} SOL`;
  const text  = `I found ${total} in my Solana wallet using DustBuster 🧹\n\nFind every dollar you forgot about in your wallet →`;
  const tweetUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;

  document.getElementById('tweet-btn').href = tweetUrl;

  document.getElementById('copy-results-btn').onclick = () => {
    const lines = [
      '🧹 DustBuster Wallet Audit',
      `Wallet: ${data.address}`,
      `Total Found: ${total}`,
    ];
    if (data.solUsd != null)               lines.push(`  💎 SOL: ${formatUsd(data.solUsd)}`);
    if (data.stakeUsd > 0)                 lines.push(`  🔒 Staked: ${formatUsd(data.stakeUsd)}`);
    if (data.totalTokenUsd > 0)            lines.push(`  🪙 Tokens: ${formatUsd(data.totalTokenUsd)}`);
    if (data.closeableSummary?.totalRentUsd > 0)
      lines.push(`  🧹 Recoverable Rent: ${formatUsd(data.closeableSummary.totalRentUsd)}`);
    lines.push('');
    lines.push('Find yours at DustBuster');

    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      const btn = document.getElementById('copy-results-btn');
      btn.textContent = '✓ Copied!';
      setTimeout(() => { btn.textContent = '📋 Copy Results'; }, 2000);
    });
  };
}

// ─── Closeable section wiring ─────────────────────────────────────────────
// (called as part of renderResults — aliased here for clarity)

function renderCloseableCard(data) {
  const summary = data.closeableSummary || {};
  const total   = summary.totalCount || 0;
  document.getElementById('close-count').textContent = `${total} account${total !== 1 ? 's' : ''}`;
  document.getElementById('close-usd').textContent   = summary.totalRentUsd != null
    ? `${formatUsd(summary.totalRentUsd)} recoverable`
    : total > 0 ? `${formatSol(summary.totalRentSol, 4)} SOL recoverable` : 'None found';
  renderCloseableSection(data);
}

// ─── Analytics event delegation ──────────────────────────────────────────

document.addEventListener('click', (e) => {
  if (e.target.closest('a[href*="sol-incinerator.com"]')) {
    track('click_incinerator');
  }
  if (e.target.closest('a[href*="jup.ag"]')) {
    track('click_jupiter');
  }
  if (e.target.closest('#tweet-btn')) {
    track('share_twitter');
  }
  const tipBtn = e.target.closest('.btn-tip');
  if (tipBtn) {
    const match = (tipBtn.getAttribute('href') || '').match(/amount=([\d.]+)/);
    track('click_tip', match ? { amount: parseFloat(match[1]) } : {});
  }
});

// ─── Copy to clipboard (event delegation) ────────────────────────────────

document.addEventListener('click', (e) => {
  const btn = e.target.closest('.copy-btn');
  if (!btn) return;
  navigator.clipboard.writeText(btn.dataset.addr).then(() => {
    const orig = btn.textContent;
    btn.textContent = '✓';
    btn.classList.add('copied');
    setTimeout(() => { btn.textContent = orig; btn.classList.remove('copied'); }, 1500);
  });
});

// ─── Tip wallet copy button ───────────────────────────────────────────────

document.getElementById('copy-tip-addr').addEventListener('click', function () {
  navigator.clipboard.writeText(TIP_WALLET).then(() => {
    this.textContent = '✓ Copied!';
    this.classList.add('copied');
    setTimeout(() => { this.textContent = 'Copy'; this.classList.remove('copied'); }, 2000);
  });
});

// ─── Utilities ────────────────────────────────────────────────────────────

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function setLoading(on) {
  scanBtn.disabled = on;
  whaleBtn.disabled = on;
  spinner.classList.toggle('active', on);
}

function showError(msg) {
  errorBox.textContent = msg;
  errorBox.classList.add('visible');
}

function hideError() {
  errorBox.classList.remove('visible');
}
