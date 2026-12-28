# TWAX system: where it stands

26 December 2026. Measured against the TWAX Complete System build specification.

## Done and live

- Website with live prices repaired and minting facts corrected, and white paper 2.2
- TWAX token and trading pool confirmed on Xeris mainnet
- Private dashboard at `/ops`: sign-in with authenticator codes, four roles, activity log, pause switch
- Live Xeris monitoring, alerts, TWAX price and trade history
- Validator page that shows seven separate steps with evidence
- Practice buybacks, burns and giveaways, with preset limits. Administrators act alone, in one tap
- Automatic checks on every code change

## Written and waiting for Xeris

| Item | What's missing |
| --- | --- |
| Node setup: one settings file, one command | The program, its checksums and approval. Rehearsed with stand-in programs, never run on a real node |
| Registration: stake and second key | The stake amount, and the XRS |
| Server health on the dashboard, with alerts | A running server |
| Creators: real deposits | Xeris runs the escrow already. Its wallet has to allow it, and it has never been used on mainnet |
| Creators: real subnets with a built-in fee | Xeris has none. Our request is in [SUBNET-SPEC.md](SUBNET-SPEC.md) |

## Partly done

| Item | What's missing |
| --- | --- |
| Alerts on your phone | Your Telegram bot's token and chat ID in Vercel |
| Real buybacks, burns and giveaways | Connect wallet, one tap, confirm in the wallet, result read from the chain. **Switched off on the live site.** On 24 December a real 2 XRS buyback and a real 100 TWAX giveaway worked on the preview, with the Xeris Wallet on iPhone. Burning is refused by the wallet itself. Still needed: an independent security check, then the owner's yes |

## On the preview only

Creators: applications, practice deposits, votes recorded on Xeris, public results anyone can recount, and payments to approved projects with a fee. Closed on the live site. Still needed: the owner's rules, the wallets, an independent security check, then the owner's yes. The white paper says this website never asks anyone to connect a wallet, so that sentence has to change on the same day Creators opens.

Faucet: holders claim, the team approves each one and pays it from a separate faucet wallet. Tested on a pretend Xeris. The live site has it closed since 28 December 2026 and records holders, so claims can open from 5 January 2027. Still needed: one small real payout on the preview, a test by someone who didn't build it, then the owner's yes. The white paper says this website never asks anyone to connect a wallet, so that sentence has to change on the day the faucet opens too.

## Waiting for the owner

1. Treasury wallet: its public address, and who controls it
2. Real limits for spending, burning and giving away. The preset ones are on until then
3. What to do with bought TWAX: hold, burn or give away
4. Speaking to Xeris

## Waiting for Xeris

1. Approval for a mainnet validator. Only three fixed producers are allowed today
2. The node program or its source, the approved version and checksums
3. The producer list with TWAX in it, and the stake
4. Server size, and what "52 GB" meant
5. 1,010 testnet XRS to practise
6. The Xeris Wallet to allow burning TWAX from a website. Today it refuses every burn
7. A way to pay many holders without confirming each one

## Left out by the specification

Miners, new consensus, token migration, automatic rewards. Subnets were left out too, until the owner asked for them on 26 December.
