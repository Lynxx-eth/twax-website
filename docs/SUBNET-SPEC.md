# What we're asking Xeris for: subnets with a built-in fee

Xeris has no subnets today (checked 26 December 2026). This page is the request, written so Xeris can build from it. Field names and order are our proposal; theirs win. A working model with tests is in `api/_lib/subnet.js` and `tools/creators.test.mjs`.

Nobody should call TWAX projects "Xeris subnets" in public until Xeris has shipped this.

## Three things to add

**1. `RegisterSubnet`**, accepted only from a governance key that Xeris and TWAX agree on.

| Field | Type | Rule |
| --- | --- | --- |
| `subnet_id` | string | unique, never reused |
| `name` | string | 60 characters at most |
| `owner` | address | receives payments |
| `fee_bps` | u32 | 0 to 1,000 (10%), fixed for good |
| `fee_wallet` | address | must exist |
| `proposal` | string | fingerprint of the TWAX vote |

**2. `SubnetTransfer`** with `subnet_id`, `from`, `amount` (u64 lamports). In one step that can't half-happen:

1. Stop if the subnet doesn't exist or is paused, if the amount is zero, or if `from` is the owner.
2. `fee = floor(amount x fee_bps / 10,000)`, `net = amount - fee`.
3. Move `fee` to the fee wallet, then `net` to the owner.
4. If either move fails, undo both.

**3. `SubnetTaxCollected`**, an event the explorer shows: `subnet_id`, `from`, `amount`, `fee`, `fee_wallet`, `signature`, `slot`.

## Also needed

- **Undo everything on failure.** Today a Xeris transaction with several instructions can finish only partly. Without this, a fee can be paid while the payment isn't.
- **Changing the fee wallet** takes two keys. Pausing a subnet takes one.
- **The Xeris Wallet** has to show and allow these, and the task escrow (`PostTask`, `ClaimTask`, `ResolveTask`, `CreateIdentity`) so application deposits can be real.
- **A task only one wallet can claim.** Today anyone can claim a deposit before TWAX does. They can't take the money, but they can hold it up until it expires, about 11 days. A `claimant` field in `PostTask` fixes that. Real deposits should stay off until it exists.
- **Reading tasks** on mainnet, with the field names documented. Our reader hasn't been checked against a real one. The task route answers 404 today.
- **Holder balances at a given block**, so a vote's snapshot takes one request.
- Same instructions on testnet first.

## Test cases

| Amount (lamports) | Fee | To the fee wallet | To the owner |
| --- | --- | --- | --- |
| 1,000,000,000 | 1% | 10,000,000 | 990,000,000 |
| 99 | 1% | 0 | 99 |
| 101 | 1% | 1 | 100 |
| 500,000,000 | 0% | 0 | 500,000,000 |
| any | 10.01% | refused | refused |
| any, no fee wallet | 1% | nothing moves | nothing moves |

## When Xeris ships it

1. Compare their instruction numbers and field order with `native` in `api/_lib/subnet.js`. Correct ours, then compare the bytes with their developer kit in a test.
2. In Vercel, for the preview only, set `XERIS_SUBNET_IX` (example `{"register":62,"transfer":63}`) and `CREATORS_NATIVE` to `on`.
3. Register one project and send a very small payment. Check both wallets on the explorer.
4. Get an independent security check, then the owner's yes, then production.
