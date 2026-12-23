// Answers copied from the real Xeris servers on 23 Dec 2026, for tests and local work.
// Block times are shifted to "now" so the fake chain looks alive.
const V = ['4p897nUzAxU9xbaQH69fa3S3hvtn9o1STiobHX4vnLoL', '6Y4eJNvkhNoRgxYNEw93TtNvWYHKp3jvomzfVwsby6XH', '86TZWQYSiRkccYEAWfU2zbTvwcDouRFFWJ4TLkuYmkB1'];
export const PRODUCERS = V;
const tok = (id, sym, name, sup, dec = 9) => `{"token_id":"${id}","symbol":"${sym}","name":"${name}","decimals":${dec},"current_supply":${sup},"max_supply":1000000000000000000,"mint_policy":"LaunchpadManaged"}`;
export const RX = 1491377045450976n, RT = 539039329782263085n;
export function routes({ blockAge = 3, quiet = null, rx = RX, rt = RT, tokenA = 'lp_twax-0mjttf5aik', roster = V } = {}) {
  const now = Date.now();
  const pick = roster.filter((v) => v !== quiet);
  const blocks = Array.from({ length: 100 }, (_, i) => `{"slot":${780337 - i},"hash":"0a","proposer":"${pick[(i * 7 + (i >> 2)) % pick.length]}","tx_count":${i % 23 === 0 ? 1 : 0},"poh_timestamp":${Math.round(now - blockAge * 1000 - i * 4090)}}`);
  return {
    '/health': '{"status":"ok"}',
    '/tokens': `{"count":3,"next_after":"x1","tokens":[]}`,
    '/tokens?after=x1': `{"count":3,"next_after":null,"tokens":[${tok('lp_twax-0mjttf5aik', 'TWAX', 'Together We Are ※eris', '1000000000000000000')},${tok('xeris_usdc', 'xUSDC', 'Xeris USD Coin', '101413747085', 6)}]}`,
    '/contract/xrs-xusdc-mainnet-v1': '{"contract":{"contract_id":"xrs-xusdc-mainnet-v1","is_active":true,"state":{"Swap":{"fee_bps":30,"reserve_a":6160983245693092,"reserve_b":99903744358,"token_a":"xrs_native","token_b":"xeris_usdc"}}},"success":true}',
    '/contract/lp_twax-0mjttf5aik_xrs_pool': `{"contract":{"contract_id":"lp_twax-0mjttf5aik_xrs_pool","contract_type":"Swap","is_active":true,"state":{"Swap":{"fee_bps":30,"reserve_a":${rt},"reserve_b":${rx},"token_a":"${tokenA}","token_b":"xrs_native"}}},"success":true}`,
    '/v2/stats': '{"success":true,"data":{"block_height":780337,"current_slot":780337,"total_transactions":8146,"total_accounts":793,"total_staked":424525263931797,"validator_count":3,"tps_estimate":0.0}}',
    '/v2/blocks?page=1&page_size=100': `{"success":true,"data":[${blocks}]}`,
    '/v2/validators': `{"data":[${roster.map((v, i) => `{"address":"${v}","blocks_proposed":${[250871, 264850, 264493][i] || 5},"stake":141508421310599,"stake_percentage":33.33333333333333}`)}],"success":true}`,
    '/price-history?pool_id=lp_twax-0mjttf5aik_xrs_pool&limit=240': `{"count":2,"history":[{"price":2.769e-6,"slot":1,"timestamp_ms":${now - 7.2e6},"token_a":"lp_twax-0mjttf5aik"},{"price":2.766731410959188e-6,"slot":780300,"timestamp_ms":${now - 6e4},"token_a":"lp_twax-0mjttf5aik"}]}`,
  };
}
// the node's own quote formula
export function answer(url, r, o = {}) {
  const m = url.match(/^\/contract\/lp_twax-0mjttf5aik_xrs_pool\/quote\?input_token=xrs_native&amount=(\d+)$/);
  if (m && r['/contract/lp_twax-0mjttf5aik_xrs_pool']) {
    const a = BigInt(m[1]), fee = a * 30n / 10000n, n = a - fee, rx = o.rx || RX, rt = o.rt || RT;
    return `{"quote":{"fee":${fee},"fee_bps":30,"input_amount":${a},"input_token":"xrs_native","output_amount":${rt * n / (rx + n)},"output_token":"lp_twax-0mjttf5aik","price_impact_pct":"0.07"},"success":true}`;
  }
  return r[url];
}
