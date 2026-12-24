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
