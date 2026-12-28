# Security

Covers the dashboard at `/ops` and its API. Written with the code by the same author, so **it is not an independent review**. Get one before any real treasury money is connected.

## What we protect, and from what

| Threat | What stops it | What is left |
| --- | --- | --- |
| Password guessing | 12+ characters, scrypt, an authenticator code that works once, limits by address and by account, an alert after 5 failures | Someone could make sign-in wait 15 minutes on a phone or browser you've never used before. Ones you've used keep working |
| A stolen session | HttpOnly, Secure, SameSite=Strict cookie. 30 minutes idle, 8 hours at most. A fresh code for sensitive actions. Sign out everywhere | A thief on an unlocked phone can look, and can pause |
| Another website sending requests as you | Origin check and a header other sites can't send | |
| A role doing more than it should | Every action checks the role on the server, with a test for each | A bad administrator. Keep them few. Removing one also cancels the invites they made |
| A stolen administrator account | The dashboard holds no keys. Every payment needs a confirmation in the owner's wallet, on their phone. The spending rules, the pause and the log apply to everyone | **Administrators act alone, by the owner's choice.** Someone with both the account and the unlocked phone can spend up to the limits |
| The wallet signs something else, or a payment is sent twice | The wallet only signs. The server checks every byte matches what it wrote (only the recent block hash may differ), saves the signature, then sends it once. A lost answer is looked up on the chain, never sent again | |
| A different wallet connected | The wallet must sign a one-time message, and must match the treasury | |
| Paying twice | One payment at a time. The server never repeats a step that might still go through. Each transaction counts once | If a wallet app changes the transaction and the owner approves an old request much later, check Xeris before continuing |
| A browser faking a result | The server checks the signature itself and reads the result from the chain | The explorer is run by Xeris, so we rely on it |
| Tampered wallet library | The exact published file (`@solana/web3.js` 1.98.4), checked by a test, loaded only for a payment | |
| A fake node report | A long random key that can only send reports. Only its fingerprint is stored. Numbers outside the normal range are dropped | A hacked node server could lie about its own health, but not about the four facts read from the chain |
| Someone pasting a seed phrase | The address box refuses it on the phone, before anything is sent | |
| A leaked database | Passwords are mixed with a server secret that isn't in the database. Authenticator keys are encrypted | Names and the activity log would be readable |
| Text that turns into code on the page | All data is escaped, and only this site's own scripts can run | |
| The server being tricked into calling a bad address | Only `https` on `xerisweb.com`, and Telegram's own address | |
| Fake or look-alike tokens | Exact token and pool IDs, never the ticker. A second token called TWAX exists | |
| Wrong or old data | Missing values show as unknown. Quotes are compared with the official node | If Xeris's servers lie, we repeat the lie |
| A flood of requests | Strangers are turned away before they reach the storage. The price is read once and shared by every visitor | A very large attack needs Vercel's own protection: Firewall, Attack Challenge Mode |
| Slowing down over time | Old practice runs and expired invites are cleared daily. The coin and holder lists can grow without breaking the page | |
| A bad package or code change | Locked versions, no package scripts, automatic checks, 0 known problems on 23 December 2026 | Turn on branch protection and two-step sign-in on GitHub |

## Creators

Attacked on 26 December 2026 by three reviewers that didn't write it, in three rounds. They are AI, like the author. **That is not an outside security check.** Everything they proved was fixed, unless a row below says otherwise, and has a test in `tools/creators.test.mjs`.

| Threat | What stops it | What is left |
| --- | --- | --- |
| Borrowed or moved TWAX voting twice | Each reading comes from one single block. There are two, a random time apart, and the lower number counts. The total can't be above the supply | Someone who borrows TWAX for hours |
| Fake, late or hidden votes | Votes are read from Xeris, and read again in full before the count. Anyone can recount | The holder list and the end block come from this site |
| A deposit taken back mid-vote | Voting opens only after TWAX holds the deposit, and it is checked again before a yes | |
| A stranger claiming a deposit before TWAX does | It is noticed, the vote is called off and the stranger is never paid | **Not solved.** The creator's deposit is stuck until it expires. Only Xeris can fix it, so real deposits stay off |
| The team taking a deposit without a yes | The treasury can't be paid without the approver's wallet. The page says so publicly if it happens | **The treasury and the approver together could do it.** The approver must be someone outside the team |
| One administrator changing where money goes | Fee wallet and approver take two administrators | Two bad administrators |
| Floods of votes or applications | Read a page at a time, and the place is saved | A flood makes counting slower |
| Floods of dust wallets | All pages are asked for at once | **From about 100,000 wallets, roughly 30 XRS to make, votes could stop opening.** Deposits then come back by themselves. A holder list at a fixed block, from Xeris, fixes it |
| Visitors using up the storage the dashboard needs | While Creators is closed, its page never touches the storage | Check the Upstash plan before opening it. The free one has a monthly limit |
| A payment charged or counted twice | Each step is saved before it is sent, and each signature counts once | Until Xeris allows it, the fee and the payment are two confirmations, so someone can pay the fee and stop |

## Faucet

Written and tested by the same author, so this is **not an independent review**. The tests are in `tools/faucet.test.mjs`.

| Threat | What stops it | What is left |
| --- | --- | --- |
| Someone breaking into the site and emptying the faucet | There is no key to steal. Every payment needs the faucet wallet's owner to confirm it on their phone | An owner who confirms without reading |
| Paying a claim twice | One lock for every change. The signature is saved before the payment is sent, once. A lost answer is looked up on Xeris. The wallet's history is searched before every payment | We rely on Xeris's explorer telling the truth |
| Claiming twice, or for someone else | A signed one-time message, one open claim per wallet, and the wait counted from the last claim | |
| Splitting or moving TWAX to claim from many wallets | Each wallet has to hold the full amount for 7 days, and is checked again before it's paid | Someone with 1,000,000 TWAX can use two wallets |
| Borrowing TWAX for a moment | Balances are recorded every 15 minutes for 7 days | A dip shorter than 15 minutes can be missed |
| Someone else getting the faucet wallet's key | Anything it sends that the dashboard didn't start is noticed within minutes and told to the team | What was in the wallet. Keep one week of rewards in it at most |
| A flood of claims | Only wallets that qualify can claim, up to the daily limit | They could use up the day's limit. Decline them |
| Paying from the treasury by mistake | The faucet and the treasury can't be the same wallet, whichever is set first | |

## Before going live

- [ ] Make the GitHub repository private
- [ ] Two-step sign-in on GitHub, Vercel and Upstash
- [ ] Delete `OPS_SETUP_CODE` in Vercel after creating the live administrator

## Before real money

- [ ] Independent security review
- [ ] Treasury wallet ownership proven, with limited funds in it
- [ ] The wallet signs on its owner's device. This website never holds a key
- [ ] The full flow tested on testnet, including a payment that fails halfway. Xeris can complete part of a transaction, so a giveaway must record each person paid
- [ ] A transaction with an unknown result is looked up before anything is sent again

What to do in an emergency is in [OPERATIONS.md](OPERATIONS.md) and [NODE.md](NODE.md).
