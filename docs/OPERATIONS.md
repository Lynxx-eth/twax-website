# TWAX Operations dashboard

Private dashboard at `/ops`. It is not linked from the public site. It reads Xeris mainnet, shows TWAX's validator status, and lets the team practise buybacks, burns and giveaways. **It cannot sign or spend by itself.** It holds no keys. For a real payment it writes the transaction, and the owner's wallet has to confirm it.

## Set up (once per environment)

1. Vercel project, **Storage**: add **Upstash for Redis** and connect it to Production and Preview.
2. **Settings, Environment Variables**: add `OPS_SECRET` (40+ random characters) and `OPS_SETUP_CODE` (16+ random characters). Mark both Sensitive.
3. Redeploy, open `/ops`, enter the setup code and create the administrator account.
4. Delete `OPS_SETUP_CODE` in Vercel.

Preview and Production keep separate accounts and records, so each is set up once.

## Roles

| Role | Can do |
| --- | --- |
| Viewer | See the dashboard |
| Operator | Propose simulations, pause, see activity |
| Finance approver | Approve, set rules, pause and resume, see activity |
| Administrator | Everything above, plus the team, wallet addresses and the node server. **Acts alone, in one tap** |

An administrator's action is done straight away, with no second person and no code. The spending rules and the pause still apply. Operators and finance approvers need someone else to approve theirs.

## How it is built

- `api/ops.js`: everything the dashboard does. Checks the session and role on every action.
- `api/node.js`: takes health reports from our node server, and nothing else. `api/_lib/node.js` judges them.
- `api/_lib/auth.js`: scrypt passwords mixed with a server secret, one-time authenticator codes (RFC 6238), sessions stored on the server, invites that work once.
- `api/_lib/net.js`: reads the Xeris node and explorer. `api/_lib/sim.js`: the simulator, in whole base units. `api/_lib/store.js`: Redis. `api/_lib/notify.js`: Telegram.
- `src/ops.html`, `site/assets/css/ops.css`, `site/assets/js/pages/ops.js`: the screens.

## The treasury wallet

Only administrators can connect a wallet, and only inside the **Xeris Wallet app**: tap **Browser** and open `/ops` there. Safari and Chrome can't see the wallet.

- **First time:** the wallet signs a one-time message (not a payment) and you enter your 6-digit code. That wallet becomes the treasury.
- **After that:** only the same wallet can connect. Any other is refused and logged. To switch, change the treasury address first, which needs a code.
- Connecting lasts for one sign-in on one phone, 8 hours at most.

## Real payments

**Off** unless `OPS_REAL_PAYMENTS` is `on` in Vercel. Nobody can switch them on from the dashboard.

On the preview site a real payment can't be above 5 XRS or 10,000 TWAX, whatever the spending rules say.

1. The administrator taps the button. Every rule is checked again with fresh balances and prices.
2. The server writes the exact transaction. The wallet shows it, and the owner confirms or rejects.
3. The dashboard waits for the Xeris explorer. Only the chain can mark it **Confirmed**.

- **The phone lost connection:** open Treasury and press **Check now**. It looks for the payment on the chain. It offers it again only after about 12 minutes, when Xeris can no longer accept the first one.
- **Buybacks need two confirmations:** one wraps the XRS so it can be traded, the next buys the TWAX.
- **Giveaways:** one holder in each confirmation, the way Xeris's own kit works. "Up to 7" can be chosen, but it hasn't been proven with the real wallet yet. At 7, 120 holders need 18 confirmations. Holders whose payment fails are tried once more, and nobody is paid twice.
- **Something goes wrong in the wallet:** the dashboard shows what the wallet said. If a confirmation can't be checked any more, the payment ends as "Ended early" and is never offered again. Look at the wallet on the Xeris explorer first.
- **A swap fails halfway:** the XRS stays in the wallet as wrapped XRS. The next buyback uses it first.

**Preset rules.** Spending rules are on from the first sign-in (`PRESET` in `api/_lib/sim.js`), for everyone, until someone saves different ones. **Use preset rules** in the Treasury tab brings them back. The owner still has to agree the real limits.

**Updates.** Our own scripts and styles are re-checked on every visit, and an open dashboard reloads itself after a new version is published, unless a pop-up is open.

Protection: HttpOnly, Secure, SameSite=Strict cookie; same-origin and header checks on every change; limits on sign-in tries; a fresh code for rules, team changes, wallet addresses, node keys and resuming, and for approvals by anyone who isn't an administrator; 30 minutes idle and 8 hours maximum; changes saved together with their log entry; upstream addresses limited to `https` on `xerisweb.com`.

## What it does not do yet

- **Message your phone until Telegram is connected.** See below.
- **Server figures** (processor, memory, disk): appear by themselves once a node server is connected. See [NODE.md](NODE.md).
- **Validator:** Xeris mainnet accepts only its fixed producers. Once Xeris approves TWAX, add the address on the Validator page.
- **Real payments:** built and switched off. Before turning them on: an independent security check, then one tiny payment of each kind.

## Alerts on your phone, day and night

On the live site, Vercel runs `api/watch.js` every 15 minutes, starting by itself. It has no public address. **On previews it starts switched off.** To try it there, open **Observability, Schedules** in Vercel, pick the preview branch, and press **Run Schedule**. After going live, check that the first run worked on the same page. On the free plan Vercel may start each run up to 15 minutes late, so a problem can take about half an hour to reach you.

To get the alerts in Telegram:

1. Message `@BotFather`, send `/newbot`, and copy the token it gives you. Open your new bot and press **Start**. Message `@userinfobot` to get your ID number.
2. In Vercel, **Environment Variables**, add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` for Preview and Production. Redeploy.
3. On the dashboard, open Overview and press **Send a test alert**.

You are told about: stopped blocks, servers not answering twice in a row, producer changes, a 15% price drop or 20% pool drop in a day, old data, 5 failed sign-ins, blocked attempts, proposals, decisions, rule and team changes, and pauses. If the scheduled check itself stops, the dashboard shows a warning, but nothing can message you.

## If something goes wrong

| Problem | Do this |
| --- | --- |
| Anything odd with the treasury | Press **Pause everything** |
| Someone's account may be stolen | **Team**, change their role or remove them. They are signed out at once |
| Your own account may be stolen | Account button, **Sign out on every device**, then have another administrator remove and re-invite you |
| Someone lost their authenticator | Remove them and send a new invite |
| `OPS_SECRET` may have leaked | Replace it in Vercel and redeploy. Every account stops working, so clear the Redis database and set up again |
| Redis token may have leaked | Rotate it in Upstash, then redeploy |
| A bad release | Vercel, **Deployments**, pick the last good one, **Instant Rollback** |
| "Storage isn't answering" | Nothing was changed. Check Upstash status |

## Test it

```
npm test
node tools/fake-node.mjs &
export TWAX_ALLOW_LOCAL_NODE=1 XERIS_MAINNET_RPC=http://127.0.0.1:8799 XERIS_EXPLORER_API=http://127.0.0.1:8799
export OPS_MEMORY_STORE=1 OPS_SECRET=local-only-secret-for-testing-0123456789 OPS_SETUP_CODE=local-setup-code-123
npm run dev &
python3 tools/ops_e2e.py     # needs Playwright
```

Memory storage and local nodes are refused on Vercel.
