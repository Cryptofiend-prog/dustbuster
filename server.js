require('dotenv').config();
const express = require('express');
const path = require('path');
const { getSolBalance, getSolPrice, getTokenAccounts, getNativeStakeAccounts, isValidAddress } = require('./lib/scanner');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── Wallet result cache (60s) ────────────────────────────────────────────

const WALLET_CACHE_TTL = 60_000;
const walletCache = new Map();

function getCachedResult(address) {
  const entry = walletCache.get(address);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > WALLET_CACHE_TTL) {
    walletCache.delete(address);
    return null;
  }
  return entry.result;
}

function setCachedResult(address, result) {
  walletCache.set(address, { result, fetchedAt: Date.now() });
}

// ─── Scan endpoint ────────────────────────────────────────────────────────

app.get('/api/scan', async (req, res) => {
  const { address } = req.query;

  if (!address) {
    return res.status(400).json({ error: 'Wallet address is required' });
  }

  if (!isValidAddress(address)) {
    return res.status(400).json({ error: 'Invalid Solana wallet address' });
  }

  const cached = getCachedResult(address);
  if (cached) return res.json({ ...cached, cached: true });

  try {
    // Fetch SOL balance and price first — price is passed to getTokenAccounts
    // so closeable rent USD can be computed in one place
    const [solBalance, solPrice, stakeData] = await Promise.all([
      getSolBalance(address),
      getSolPrice().catch(() => null),
      getNativeStakeAccounts(address),
    ]);

    const solUsd = solPrice != null ? solBalance * solPrice : null;
    const stakeUsd = solPrice != null ? stakeData.totalStakedSol * solPrice : null;

    let tokenData = null;
    try {
      tokenData = await getTokenAccounts(address, solPrice);
    } catch (err) {
      console.error('Token scan error:', err.message);
    }

    const {
      tokens = [],
      liquidStakingTokens = [],
      lpTokens = [],
      totalTokenUsd = 0,
      closeableByCategory = { empty: [], dust: [], duplicate: [] },
      closeableSummary = {
        totalCount: 0, totalAccountCount: 0,
        totalRentSol: 0, totalRentUsd: null,
        estCloseFeeSOl: 0, estCloseFeeUsd: null,
        percentOfAccounts: 0,
      },
    } = tokenData ?? {};

    const totalFoundUsd = solUsd != null
      ? solUsd + totalTokenUsd + (closeableSummary.totalRentUsd ?? 0) + (stakeUsd ?? 0)
      : null;

    const result = {
      address,
      // SOL
      solBalance,
      solPrice,
      solUsd,
      pricingAvailable: solPrice != null,
      // Tokens
      tokens,
      liquidStakingTokens,
      lpTokens,
      totalTokenUsd,
      tokenScanAvailable: tokenData != null,
      // Native stake
      nativeStake: stakeData.stakes,
      totalStakedSol: stakeData.totalStakedSol,
      stakeUsd,
      // Closeable
      closeableByCategory,
      closeableSummary,
      // Grand total
      totalFoundUsd,
      cached: false,
    };

    setCachedResult(address, result);
    res.json(result);
  } catch (err) {
    console.error('Scan error:', err.message);
    res.status(500).json({ error: 'Failed to fetch wallet data. Try again.' });
  }
});

// Export for Vercel serverless; listen only when run directly
module.exports = app;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`DustBuster running at http://localhost:${PORT}`);
    console.log(`Helius RPC: ${process.env.HELIUS_API_KEY ? 'connected' : 'MISSING KEY'}`);
  });
}
