# TWAX system: where it stands

23 December 2026. Measured against the TWAX Complete System build specification.

## Done, on the private preview

- Existing website kept as it is, with live prices repaired and minting facts corrected
- TWAX token and trading pool confirmed on Xeris mainnet
- Private dashboard: sign-in with authenticator codes, four roles, activity log, pause switch
- Live Xeris monitoring, alerts, TWAX price and trade history
- Validator page that shows seven separate steps with evidence
- Practice buybacks, burns and giveaways, with limits and approval by a second person
- White paper 2.2, runbooks, security write-up, node kit, automatic checks on every code change

## Partly done

| Item | What's missing |
| --- | --- |
| Checks every 15 minutes, day and night | Built and tested here. Vercel starts it when the site goes live, so its first real run still has to be confirmed |
| Alerts on your phone | Built and tested. Needs your Telegram bot's token and chat ID in Vercel |
| Node setup | Scripts are ready. Never run on a real node, because its source isn't public |
| Server figures (processor, memory, disk) | Needs the server |
| Record of real transactions | Practice records exist. Real ones come with signing |

## Waiting for the owner

1. Treasury wallet: its public address, and who controls it
2. Real limits for spending, burning and giving away
3. Who proposes and who approves
4. What to do with bought TWAX: hold, burn or give away. The specification leaves out *automatic* rewards, so giveaways are started by a person

## Waiting for Xeris

1. Permission to run a mainnet validator. Only three fixed producers are allowed today
2. Access to the node program, its approved version and checksum
3. Server size, and what "52 GB" meant
4. 1,000 testnet XRS to practise

## Not started, on purpose

- **Real buybacks, burns and giveaways.** They need the owner's answers, a connected treasury wallet and an independent security review.
- **Subnet, miners, new consensus, automatic rewards.** Left out by the specification.
