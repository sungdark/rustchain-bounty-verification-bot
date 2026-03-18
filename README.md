# RustChain Bounty Verification Bot

🤖 GitHub Action that automatically verifies bounty star/follow claims for RustChain bounties.

## Features

- ✅ Checks if user follows @Scottcjn
- ✅ Counts how many Scottcjn repositories the user has starred
- ✅ Verifies RustChain wallet exists and gets current balance
- ✅ Checks if article URLs are live (supports dev.to and Medium)
- ✅ Basic word count checking for articles
- ✅ Detects duplicate claims/previous payments
- ✅ Posts a clean verification table with suggested payout

## Usage

Add this workflow to `.github/workflows/verify-bounty.yml`:

```yaml
name: Verify Bounty Claims

on:
  issue_comment:
    types: [created]

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: Scottcjn/rustchain-bounty-bot@v1
        with:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          RUSTCHAIN_NODE_URL: ${{ secrets.RUSTCHAIN_NODE_URL }}
          TARGET_OWNER: 'Scottcjn'
          RATE_PER_STAR: '1.0'
          FOLLOW_BONUS: '5'
```

## Configuration

| Input | Description | Default |
|-------|-------------|---------|
| `GITHUB_TOKEN` | GitHub API token (automatically provided) | required |
| `RUSTCHAIN_NODE_URL` | URL of your RustChain node | required |
| `TARGET_OWNER` | GitHub owner to check for stars/follows | `Scottcjn` |
| `RATE_PER_STAR` | RTC reward per starred repository | `1.0` |
| `FOLLOW_BONUS` | Extra RTC bonus for following the owner | `5` |

## How it works

1. The action triggers when a new comment is created on a bounty issue
2. It detects claiming keywords ("Claiming", "Wallet:", etc.)
3. Extracts username, wallet address, and article URL from the comment
4. Runs all the verification checks via GitHub API and RustChain node API
5. Posts a nicely formatted verification comment with the suggested payout

## Example Output

```
## 🤖 Automated Verification for @username

| Check | Result |
|-------|--------|
| Follows @Scottcjn | ✅ Yes |
| Scottcjn repos starred | **45** |
| Wallet exists | ✅ Yes (Balance: 10.5 RTC) |
| Article link | ✅ Live (dev.to, 612 words) |
| Previous claims | ✅ No previous payments found |

**💡 Suggested payout**: 50.00 RTC (5 RTC follow bonus + 45 stars × 1.0 RTC = 50.00 RTC)

> *Verification provided by RustChain Bounty Verification Bot*
```

## Milestones Implemented

- ✅ Star/follow verification (30 RTC)
- ✅ Wallet existence check (+10 RTC)  
- ✅ Article/URL verification (+10 RTC)
- ✅ Dev.to article word count check (+10 RTC)
- ✅ Duplicate claim detection (+15 RTC)

Total: **75 RTC**

## Development

```bash
npm install
npm run build
```

Output is compiled to `dist/index.js` which is used by the GitHub Action.

## License

MIT
