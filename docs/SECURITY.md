# Security

Covers the dashboard at `/ops` and its API. Written with the code by the same author, so **it is not an independent review**. Get one before any real treasury money is connected.

## What we protect, and from what

| Threat | What stops it | What is left |
| --- | --- | --- |
| Password guessing | 12+ characters, scrypt, an authenticator code that works once, limits by address and by account, an alert after 5 failures | Someone could lock an account out for 15 minutes on purpose |
| A stolen session | HttpOnly, Secure, SameSite=Strict cookie. 30 minutes idle, 8 hours at most. A fresh code for sensitive actions. Sign out everywhere | A thief on an unlocked phone can look, and can pause |
| Another website sending requests as you | Origin check and a header other sites can't send | |
| A role doing more than it should | Every action checks the role on the server, with a test for each | A bad administrator. Keep them few |
| One person moving treasury funds alone | Nobody can approve their own request. No code here signs or sends anything | A person who controls two accounts |
| A leaked database | Passwords are mixed with a server secret that isn't in the database. Authenticator keys are encrypted | Names and the activity log would be readable |
| Text that turns into code on the page | All data is escaped, and only this site's own scripts can run | |
| The server being tricked into calling a bad address | Only `https` on `xerisweb.com`, and Telegram's own address | |
| Fake or look-alike tokens | Exact token and pool IDs, never the ticker. A second token called TWAX exists | |
| Wrong or old data | Missing values show as unknown. Quotes are compared with the official node | If Xeris's servers lie, we repeat the lie |
| A bad package or code change | Locked versions, no package scripts, automatic checks, 0 known problems on 23 December 2026 | Turn on branch protection and two-step sign-in on GitHub |

## Before going live

- [ ] Make the GitHub repository private
- [ ] Two-step sign-in on GitHub, Vercel and Upstash
- [ ] Delete `OPS_SETUP_CODE` in Vercel after creating the live administrator
- [ ] At least two people, so approvals work

## Before real money

- [ ] Independent security review
- [ ] Treasury wallet ownership proven, with limited funds in it
- [ ] The wallet signs on its owner's device. This website never holds a key
- [ ] The full flow tested on testnet, including a payment that fails halfway. Xeris can complete part of a transaction, so a giveaway must record each person paid
- [ ] A transaction with an unknown result is looked up before anything is sent again

What to do in an emergency is in [OPERATIONS.md](OPERATIONS.md) and [NODE.md](NODE.md).
