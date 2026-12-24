# TWAX Operations dashboard

Private dashboard at `/ops`. It is not linked from the public site. It reads Xeris mainnet, shows TWAX's validator status, and lets the team practise buybacks, burns and giveaways. **It cannot sign, send or spend anything.** `api/_lib/tx.js` can build the instructions a wallet would sign, but nothing uses it yet.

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

**Preset rules.** Spending rules are on from the first sign-in (`PRESET` in `api/_lib/sim.js`), for everyone, until someone saves different ones. **Use preset rules** in the Treasury tab brings them back. The owner still has to agree the real limits.

**Updates.** Our own scripts and styles are re-checked on every visit, and an open dashboard reloads itself after a new version is published, unless a pop-up is open.

Protection: HttpOnly, Secure, SameSite=Strict cookie; same-origin and header checks on every change; limits on sign-in tries; a fresh code for rules, team changes, wallet addresses, node keys and resuming, and for approvals by anyone who isn't an administrator; 30 minutes idle and 8 hours maximum; changes saved together with their log entry; upstream addresses limited to `https` on `xerisweb.com`.

## What it does not do yet

- **Message your phone until Telegram is connected.** See below.
- **Server figures** (processor, memory, disk): appear by themselves once a node server is connected. See [NODE.md](NODE.md).
- **Validator:** Xeris mainnet accepts only its fixed producers. Once Xeris approves TWAX, add the address on the Validator page.
- **Real buybacks:** need the treasury wallet connected for signing and an independent security review. The instructions are already built and match Xeris's own developer kit.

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
