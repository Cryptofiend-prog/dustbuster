require('dotenv').config();
const { Connection, PublicKey, LAMPORTS_PER_SOL, StakeProgram } = require('@solana/web3.js');
const { TOKEN_PROGRAM_ID } = require('@solana/spl-token');

const HELIUS_KEY = process.env.HELIUS_API_KEY;
if (!HELIUS_KEY) throw new Error('HELIUS_API_KEY missing from .env');

const connection = new Connection(
  `https://mainnet.helius-rpc.com/?api-key=${HELIUS_KEY}`,
  'confirmed'
);

// ─── Constants ────────────────────────────────────────────────────────────

const RENT_PER_ACCOUNT_SOL = 0.00203928;    // standard SPL token account rent
const CLOSE_FEE_PER_TX_SOL = 0.000005;      // ~5000 lamports per close tx
const DUST_THRESHOLD_USD   = 0.01;
const ACTIVITY_CHECK_LIMIT = 30;            // max accounts to get last activity for
const ACTIVITY_CONCURRENCY = 5;

// ─── Utilities ────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn, retries = 1, delayMs = 600) {
  try {
    return await fn();
  } catch (err) {
    if (retries === 0) throw err;
    await sleep(delayMs);
    return withRetry(fn, retries - 1, delayMs * 2);
  }
}

// ─── SOL price cache (60s) ────────────────────────────────────────────────

let priceCache = { usd: null, fetchedAt: 0 };

async function fetchFromCoinGecko() {
  const res = await fetch(
    'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd',
    { signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  const json = await res.json();
  const price = parseFloat(json?.solana?.usd);
  if (!isFinite(price)) throw new Error('Unexpected CoinGecko response');
  return price;
}

async function fetchFromBinance() {
  const res = await fetch(
    'https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT',
    { signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) throw new Error(`Binance ${res.status}`);
  const json = await res.json();
  const price = parseFloat(json?.price);
  if (!isFinite(price)) throw new Error('Unexpected Binance response');
  return price;
}

async function getSolPrice() {
  const now = Date.now();
  if (priceCache.usd !== null && now - priceCache.fetchedAt < 60_000) {
    return priceCache.usd;
  }
  let price;
  try { price = await fetchFromCoinGecko(); }
  catch { price = await fetchFromBinance(); }
  priceCache = { usd: price, fetchedAt: now };
  return price;
}

// ─── Token metadata list (Solana Labs, 1hr cache) ─────────────────────────

let tokenListCache = { map: null, fetchedAt: 0 };

async function getTokenMetadataMap() {
  const now = Date.now();
  if (tokenListCache.map && now - tokenListCache.fetchedAt < 3_600_000) {
    return tokenListCache.map;
  }
  try {
    const res = await fetch(
      'https://raw.githubusercontent.com/solana-labs/token-list/main/src/tokens/solana.tokenlist.json',
      { signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) throw new Error(`Token list ${res.status}`);
    const json = await res.json();
    const map = new Map();
    for (const token of json.tokens) {
      map.set(token.address, { symbol: token.symbol, name: token.name, logoURI: token.logoURI });
    }
    tokenListCache = { map, fetchedAt: now };
    return map;
  } catch {
    return tokenListCache.map || new Map();
  }
}

// ─── DexScreener batch pricing (sequential with 100ms gap) ───────────────

const DEXSCREENER_BATCH = 30;
const BATCH_DELAY_MS = 100;

async function getDexPrices(mints) {
  const priceMap = new Map();
  const batches = [];
  for (let i = 0; i < mints.length; i += DEXSCREENER_BATCH) {
    batches.push(mints.slice(i, i + DEXSCREENER_BATCH));
  }

  for (const batch of batches) {
    try {
      const res = await withRetry(() =>
        fetch(
          `https://api.dexscreener.com/tokens/v1/solana/${batch.join(',')}`,
          { signal: AbortSignal.timeout(8000) }
        )
      );
      if (res.ok) {
        const pairs = await res.json();
        for (const pair of pairs) {
          const mint = pair.baseToken?.address;
          if (!mint || priceMap.has(mint)) continue;
          priceMap.set(mint, {
            priceUsd: parseFloat(pair.priceUsd) || 0,
            symbol: pair.baseToken?.symbol || null,
            name: pair.baseToken?.name || null,
          });
        }
      }
    } catch { /* skip failed batch */ }
    if (batches.length > 1) await sleep(BATCH_DELAY_MS);
  }

  return priceMap;
}

// ─── Last activity fetch (batched, limited) ───────────────────────────────

async function getLastActivities(addresses) {
  const results = new Map();
  const toCheck = addresses.slice(0, ACTIVITY_CHECK_LIMIT);

  for (let i = 0; i < toCheck.length; i += ACTIVITY_CONCURRENCY) {
    const batch = toCheck.slice(i, i + ACTIVITY_CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map((addr) =>
        connection.getSignaturesForAddress(new PublicKey(addr), { limit: 1 })
      )
    );
    settled.forEach((r, j) => {
      const addr = batch[j];
      if (r.status === 'fulfilled' && r.value.length > 0 && r.value[0].blockTime) {
        results.set(addr, r.value[0].blockTime * 1000); // ms timestamp
      } else {
        results.set(addr, null);
      }
    });
    if (i + ACTIVITY_CONCURRENCY < toCheck.length) await sleep(BATCH_DELAY_MS);
  }

  return results;
}

// ─── Liquid staking token registry ───────────────────────────────────────

const LIQUID_STAKING_MINTS = new Map([
  ['mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', { platform: 'Marinade',    manageUrl: 'https://marinade.finance/app/staking/' }],
  ['J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', { platform: 'Jito',       manageUrl: 'https://www.jito.network/staking/' }],
  ['bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1', { platform: 'BlazeStake',  manageUrl: 'https://stake.solblaze.org' }],
  ['7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj', { platform: 'Lido (stSOL)', manageUrl: 'https://solana.lido.fi' }],
]);

const STAKE_PROGRAM_ID = StakeProgram.programId;

// ─── LP token detection ────────────────────────────────────────────────────

function detectLPToken(symbol, name) {
  const s = symbol || '';
  const n = (name || '').toLowerCase();
  // Raydium/Orca v2 LP tokens typically have "TOKEN-TOKEN" symbol
  if (/^[A-Z0-9]{2,10}-[A-Z0-9]{2,10}$/.test(s)) return true;
  if (n.includes(' lp') || n.startsWith('lp ') || n.includes('lp token') || n.includes('liquidity pool')) return true;
  return false;
}

// ─── Native stake accounts ─────────────────────────────────────────────────

async function getNativeStakeAccounts(address) {
  try {
    const stakeAccounts = await withRetry(() =>
      connection.getParsedProgramAccounts(STAKE_PROGRAM_ID, {
        filters: [{ memcmp: { offset: 44, bytes: address } }], // withdrawer = owner
      })
    );

    const stakes = [];
    let totalStakedSol = 0;

    for (const { pubkey: acc, account } of stakeAccounts) {
      const parsed = account.data?.parsed;
      if (!parsed) continue;

      const sol = account.lamports / LAMPORTS_PER_SOL;
      const info = parsed.info || {};
      const delegation = info.stake?.delegation;
      const validator  = delegation?.voter || null;
      const deactivationEpoch = delegation?.deactivationEpoch;
      const isActive = !deactivationEpoch || deactivationEpoch === '18446744073709551615';
      const status = delegation
        ? (isActive ? 'active' : 'deactivating')
        : 'inactive';

      totalStakedSol += sol;
      stakes.push({
        accountAddress: acc.toString(),
        sol,
        validator,
        status,
        activationEpoch: delegation?.activationEpoch || null,
      });
    }

    return { stakes, totalStakedSol };
  } catch (err) {
    console.error('Stake scan error:', err.message);
    return { stakes: [], totalStakedSol: 0 };
  }
}

// ─── Spam detection ───────────────────────────────────────────────────────

const SPAM_PATTERNS = [/free/i, /airdrop/i, /claim/i, /visit/i, /http/i, /\.com/i, /\.io/i];

function isSpam(symbol, name) {
  const text = `${symbol || ''} ${name || ''}`;
  return SPAM_PATTERNS.some((p) => p.test(text));
}

// ─── Build one closeable item ──────────────────────────────────────────────

function buildCloseableItem({ accountAddress, mint, balance, reason, metadataMap, dexPrices, solPrice, lastActivityMs }) {
  const listMeta = metadataMap.get(mint);
  const dexMeta  = dexPrices.get(mint);

  const symbol   = listMeta?.symbol || dexMeta?.symbol || null;
  const name     = listMeta?.name   || dexMeta?.name   || null;
  const priceUsd = dexMeta?.priceUsd ?? 0;
  const valueUsd = balance * priceUsd;

  const recoverableRentUsd = solPrice != null ? RENT_PER_ACCOUNT_SOL * solPrice : null;

  const daysInactive = lastActivityMs != null
    ? Math.floor((Date.now() - lastActivityMs) / 86_400_000)
    : null;

  const reasonLabels = {
    empty: 'Empty Account',
    dust:  'Dust (< $0.01)',
    duplicate: 'Duplicate',
  };

  return {
    accountAddress,
    mint,
    symbol,
    name,
    balance,
    valueUsd,
    recoverableRentSol: RENT_PER_ACCOUNT_SOL,
    recoverableRentUsd,
    lastActivityMs: lastActivityMs ?? null,
    daysInactive,
    reason,
    reasonLabel: reasonLabels[reason],
  };
}

// ─── Main token scanner ───────────────────────────────────────────────────

async function getTokenAccounts(address, solPrice) {
  const pubkey = new PublicKey(address);

  const [rawAccounts, metadataMap] = await Promise.all([
    withRetry(() =>
      connection.getParsedTokenAccountsByOwner(pubkey, { programId: TOKEN_PROGRAM_ID })
    ),
    getTokenMetadataMap(),
  ]);

  const totalAccountCount = rawAccounts.value.length;

  // ── Step 1: separate zero-balance (empty) from non-zero ──────────────────
  const emptyRaw = [];     // { accountAddress, mint }
  const nonEmpty = [];     // { accountAddress, mint, balance, decimals }

  for (const { pubkey: accPubkey, account } of rawAccounts.value) {
    const info     = account.data.parsed.info;
    const mint     = info.mint;
    const uiAmount = info.tokenAmount.uiAmount || 0;
    const decimals = info.tokenAmount.decimals;
    const addr     = accPubkey.toString();

    if (uiAmount === 0) {
      emptyRaw.push({ accountAddress: addr, mint });
    } else {
      nonEmpty.push({ accountAddress: addr, mint, balance: uiAmount, decimals });
    }
  }

  // ── Step 2: find duplicates (multiple non-zero accounts for same mint) ───
  const byMint = new Map(); // mint → array of nonEmpty entries, sorted desc by balance
  for (const entry of nonEmpty) {
    if (!byMint.has(entry.mint)) byMint.set(entry.mint, []);
    byMint.get(entry.mint).push(entry);
  }

  const primaryAccounts   = []; // highest-balance account per mint → goes to tokens
  const duplicateRaw      = []; // all others → closeable.duplicate

  for (const [, entries] of byMint) {
    entries.sort((a, b) => b.balance - a.balance);
    primaryAccounts.push(entries[0]);
    for (const dup of entries.slice(1)) {
      duplicateRaw.push(dup);
    }
  }

  // ── Step 3: price all non-zero mints ─────────────────────────────────────
  const allNonZeroMints = [...new Set(nonEmpty.map((e) => e.mint))];
  const dexPrices = allNonZeroMints.length > 0
    ? await getDexPrices(allNonZeroMints)
    : new Map();

  // ── Step 4: separate dust from primary tokens ─────────────────────────────
  const dustRaw    = [];
  const tokenRaw   = [];

  for (const entry of primaryAccounts) {
    const dexMeta  = dexPrices.get(entry.mint);
    const priceUsd = dexMeta?.priceUsd ?? 0;
    const valueUsd = entry.balance * priceUsd;

    if (valueUsd < DUST_THRESHOLD_USD) {
      dustRaw.push(entry);
    } else {
      tokenRaw.push(entry);
    }
  }

  // ── Step 5: build clean tokens array (with liquid staking + LP tags) ────
  const tokens           = [];
  const liquidStakingTokens = [];
  const lpTokens         = [];

  for (const { mint, balance, decimals, accountAddress } of tokenRaw) {
    const listMeta = metadataMap.get(mint);
    const dexMeta  = dexPrices.get(mint);
    const symbol   = listMeta?.symbol || dexMeta?.symbol || null;
    const name     = listMeta?.name   || dexMeta?.name   || null;
    const priceUsd = dexMeta?.priceUsd ?? 0;
    const valueUsd = balance * priceUsd;

    if (isSpam(symbol, name)) continue;

    const base = { mint, symbol, name, balance, decimals, priceUsd, valueUsd, accountAddress };

    const lsMeta = LIQUID_STAKING_MINTS.get(mint);
    if (lsMeta) {
      liquidStakingTokens.push({ ...base, platform: lsMeta.platform, manageUrl: lsMeta.manageUrl });
      continue;
    }

    if (detectLPToken(symbol, name)) {
      lpTokens.push(base);
      continue;
    }

    tokens.push(base);
  }

  tokens.sort((a, b) => b.valueUsd - a.valueUsd);
  liquidStakingTokens.sort((a, b) => b.valueUsd - a.valueUsd);
  lpTokens.sort((a, b) => b.valueUsd - a.valueUsd);

  const totalTokenUsd = tokens.reduce((sum, t) => sum + t.valueUsd, 0)
    + liquidStakingTokens.reduce((sum, t) => sum + t.valueUsd, 0)
    + lpTokens.reduce((sum, t) => sum + t.valueUsd, 0);

  // ── Step 6: get last activity for all closeable accounts ──────────────────
  const allCloseableAddresses = [
    ...emptyRaw.map((a) => a.accountAddress),
    ...dustRaw.map((a) => a.accountAddress),
    ...duplicateRaw.map((a) => a.accountAddress),
  ];

  const lastActivities = allCloseableAddresses.length > 0
    ? await getLastActivities(allCloseableAddresses)
    : new Map();

  // ── Step 7: build closeable item objects ─────────────────────────────────
  const ctx = { metadataMap, dexPrices, solPrice };

  const emptyItems = emptyRaw.map((r) =>
    buildCloseableItem({ ...r, balance: 0, reason: 'empty', ...ctx,
      lastActivityMs: lastActivities.get(r.accountAddress) ?? null })
  );

  const dustItems = dustRaw.map((r) =>
    buildCloseableItem({ ...r, reason: 'dust', ...ctx,
      lastActivityMs: lastActivities.get(r.accountAddress) ?? null })
  );

  const duplicateItems = duplicateRaw.map((r) =>
    buildCloseableItem({ ...r, reason: 'duplicate', ...ctx,
      lastActivityMs: lastActivities.get(r.accountAddress) ?? null })
  );

  // ── Step 8: build summary ─────────────────────────────────────────────────
  const closeableCount   = emptyItems.length + dustItems.length + duplicateItems.length;
  const totalRentSol     = closeableCount * RENT_PER_ACCOUNT_SOL;
  const estCloseFeeSOl   = closeableCount * CLOSE_FEE_PER_TX_SOL;
  const totalRentUsd     = solPrice != null ? totalRentSol * solPrice : null;
  const estCloseFeeUsd   = solPrice != null ? estCloseFeeSOl * solPrice : null;
  const percentOfAccounts = totalAccountCount > 0
    ? Math.round((closeableCount / totalAccountCount) * 100)
    : 0;

  return {
    tokens,
    liquidStakingTokens,
    lpTokens,
    totalTokenUsd,
    closeableByCategory: {
      empty: emptyItems,
      dust: dustItems,
      duplicate: duplicateItems,
    },
    closeableSummary: {
      totalCount: closeableCount,
      totalAccountCount,
      totalRentSol,
      totalRentUsd,
      estCloseFeeSOl,
      estCloseFeeUsd,
      percentOfAccounts,
    },
  };
}

// ─── SOL balance ──────────────────────────────────────────────────────────

async function getSolBalance(address) {
  const pubkey = new PublicKey(address);
  const lamports = await withRetry(() => connection.getBalance(pubkey));
  return lamports / LAMPORTS_PER_SOL;
}

function isValidAddress(address) {
  try {
    new PublicKey(address);
    return true;
  } catch {
    return false;
  }
}

module.exports = { getSolBalance, getSolPrice, getTokenAccounts, getNativeStakeAccounts, isValidAddress, RENT_PER_ACCOUNT_SOL };
