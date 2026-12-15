import assert from 'node:assert/strict';
import {access, writeFile} from 'node:fs/promises';
import {Asset, Keypair, Horizon, Networks, Operation, TransactionBuilder} from '@stellar/stellar-sdk';

// Fixed official TESTNET URLs and throwaway in-process keys only.
await access('classic-evidence.json').then(() => {throw Error('Use a clean directory to generate new evidence.');}, e => {if (e.code !== 'ENOENT') throw e;});
const base = 'https://horizon-testnet.stellar.org';
const server = new Horizon.Server(base, {allowHttp:false, timeout:15000});
const network = await server.root();
assert.equal(network.network_passphrase, Networks.TESTNET);
const operator = Keypair.random();
const claimant = Keypair.random();
const aid = claimant.publicKey();
const issuer = operator.publicKey();
const asset = new Asset('DEMOUSD', issuer); // intentionally NOT Circle USDC
const amount = '30.0000000';
const topUp = '0.5000000';
const friendbot = await fetch('https://friendbot.stellar.org/?addr=' + issuer, {signal:AbortSignal.timeout(20000)});
if (!friendbot.ok) throw Error('Friendbot HTTP ' + friendbot.status);
const build = async (operations) => {
  const b = new TransactionBuilder(await server.loadAccount(issuer), {fee:'1000',networkPassphrase:Networks.TESTNET});
  for (const op of operations) b.addOperation(op);
  return b.setTimeout(90).build();
};
const setup = await build([Operation.createAccount({destination:aid,startingBalance:'1'})]);
setup.sign(operator);
const accountCreation = (await server.submitTransaction(setup)).hash;
const balances = async () => {
 const a = await server.loadAccount(aid);
 return {
   xlm:a.balances.find(b=>b.asset_type==='native').balance,
   demoUsd:a.balances.find(b=>b.asset_code===asset.code && b.asset_issuer===issuer)?.balance ?? null,
 };
};
const before = await balances();
assert.deepEqual(before,{xlm:'1.0000000',demoUsd:null});
async function transaction(limit){
 const tx = await build([
   Operation.payment({destination:aid,asset:Asset.native(),amount:topUp}),
   Operation.changeTrust({source:aid,asset,limit}),
   Operation.payment({destination:aid,asset,amount}),
 ]);
 tx.sign(operator,claimant);
 return tx;
}
const failed = await transaction('1');
let rejected;
try { await server.submitTransaction(failed); }
catch(e){ rejected=e.response?.data?.extras?.result_codes; if(!rejected) throw e; }
assert.deepEqual(rejected?.operations,['op_success','op_success','op_line_full']);
const afterFailure = await balances();
assert.deepEqual(afterFailure,before,'recipient top-up and trustline must roll back');
const good = await transaction(amount);
const success = await server.submitTransaction(good);
const afterSuccess = await balances();
assert.deepEqual(afterSuccess,{xlm:'1.5000000',demoUsd:amount});
const proof = {network:'Stellar Testnet', layer:'classic comparator; not Soroban', timestamp:new Date().toISOString(),
  asset:{code:asset.code,issuer}, claimant:aid, accountCreation,
  rollback:{hash:Buffer.from(failed.hash()).toString('hex'), rejection:rejected, before,after:afterFailure},
  success:{hash:success.hash, after:afterSuccess}};
await writeFile('classic-evidence.json',JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(proof,null,2));
