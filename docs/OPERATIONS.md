# TWAX Operations dashboard

Private dashboard at `/ops`. It is not linked from the public site. It reads Xeris mainnet, shows TWAX's validator status and simulates buybacks. **It cannot sign, send or spend anything:** there is no code in this repository that creates a transaction.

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
| Administrator | Everything above, plus the team |

Nobody can approve their own proposal, whatever their role.

## How it is built

- `api/ops.js`: the only endpoint. Checks the session and role on every action.
- `api/_lib/auth.js`: scrypt passwords mixed with a server secret, one-time authenticator codes (RFC 6238), sessions stored on the server, invites that work once.
- `api/_lib/net.js`: reads the Xeris node and explorer. `api/_lib/sim.js`: the simulator, in whole base units. `api/_lib/store.js`: Redis.
- `src/ops.html`, `site/assets/css/ops.css`, `site/assets/js/pages/ops.js`: the screens.

Protection: HttpOnly, Secure, SameSite=Strict cookie; same-origin and header checks on every change; limits on sign-in tries; a fresh code for approvals, rules, team changes and resuming; 30 minutes idle and 8 hours maximum; changes saved together with their log entry; upstream addresses limited to `https` on `xerisweb.com`.

## What it does not do yet

- **Watch around the clock.** Checks run while the dashboard is open, or when a scheduler calls `/api/ops?do=tick` with `CRON_SECRET`. Alerts are shown and logged, not sent to a phone.
- **Server figures** (processor, memory, disk, uptime): need a node server.
- **Validator:** Xeris mainnet accepts only its fixed producers. Set `TWAX_VALIDATOR_ADDRESS` once Xeris approves TWAX.
- **Real buybacks:** need a treasury wallet, a decision on the bought TWAX, a secure signer and an independent security review.

## If something goes wrong

| Problem | Do this |
| --- | --- |
| Anything odd with buybacks | Press **Pause buybacks** |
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
