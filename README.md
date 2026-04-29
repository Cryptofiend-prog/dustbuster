# DustBuster 🧹

**Find every dollar you forgot about in your Solana wallet**

DustBuster scans any Solana wallet and surfaces hidden value: SOL balance, SPL tokens, liquid staking positions, LP tokens, native stake accounts, and recoverable rent from closeable token accounts.

## Features

- Full wallet audit in seconds
- Recoverable rent detection (empty / dust / duplicate token accounts)
- Jupiter swap links for dust tokens (with referral)
- Sol Incinerator integration for account cleanup
- Tip jar with Solana deep links and QR code
- 100% read-only — never touches your wallet

## Tech Stack

- **Backend:** Node.js · Express
- **Solana:** [@solana/web3.js](https://github.com/solana-labs/solana-web3.js) · [@solana/spl-token](https://github.com/solana-labs/solana-program-library)
- **RPC:** [Helius](https://helius.dev)
- **Pricing:** CoinGecko · DexScreener
- **Deploy:** Vercel (serverless)

## Running Locally

```bash
# 1. Install dependencies
npm install

# 2. Create .env from example
cp .env.example .env
# → Add your HELIUS_API_KEY

# 3. Start the server
node server.js

# 4. Open http://localhost:3000
```

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `HELIUS_API_KEY` | Yes | Helius RPC key — get one free at helius.dev |
| `JUPITER_REFERRAL_KEY` | No | Jupiter referral wallet address |
| `TIP_WALLET_ADDRESS` | No | Tip jar recipient wallet |

Set these in the Vercel dashboard under **Settings → Environment Variables** before deploying.

## Deploy to Vercel

```bash
npm i -g vercel
vercel login
vercel deploy
```

Or connect the GitHub repo to Vercel via the web dashboard for automatic deploys on push.

## License

MIT
