import assert from 'node:assert/strict';
import {readFile, writeFile, access} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {
  Address, Asset, authorizeEntry, Contract, Horizon, Keypair, nativeToScVal,
  Networks, Operation, rpc, scValToNative, TransactionBuilder,
} from '@stellar/stellar-sdk';

const rpcServer = new rpc.Server('https://soroban-testnet.stellar.org', {timeout:20000});
const horizon = new Horizon.Server('https://horizon-testnet.stellar.org', {timeout:20000});
await access('soroban-evidence.json').then(() => {throw Error('Use a clean directory to generate new evidence.');}, e => {if (e.code !== 'ENOENT') throw e;});
assert.equal((await horizon.root()).network_passphrase, Networks.TESTNET);
assert.equal((await rpcServer.getNetwork()).passphrase, Networks.TESTNET);
const rich = Keypair.random(), fresh = Keypair.random(), retry = Keypair.random();
const payout = 300_000_000n, reserve = 5_000_000n;
const testDollar = new Asset('DEMOUSD',rich.publicKey());
const dollars = testDollar.contractId(Networks.TESTNET);
const xlm = Asset.native().contractId(Networks.TESTNET);
const addr = a => new Address(typeof a === 'string' ? a : a.publicKey()).toScVal();
const num = a => nativeToScVal(a,{type:'i128'});
const hex = b => Buffer.from(b).toString('hex');
const wasm = async name => readFile(`target/wasm32v1-none/release/first_claim_${name}.wasm`);
const build = (account, ...ops) => {
 const b = new TransactionBuilder(account,{fee:'1000',networkPassphrase:Networks.TESTNET});
 for(const op of ops) b.addOperation(op);
 return b.setTimeout(150).build();
};
const rpcAccount = () => horizon.loadAccount(rich.publicKey());
async function simulate(op) {
 const tx = build(await rpcAccount(),op);
 return [tx, await rpcServer.simulateTransaction(tx)];
}
async function submit(op, signer) {
 const [raw, simulation] = await simulate(op);
 if (!rpc.Api.isSimulationSuccess(simulation)) throw Error('Simulation: '+(simulation.error ?? simulation.id));
 const assembled = rpc.assembleTransaction(raw,simulation).build();
 const invoke = assembled.operations[0];
 const auth = [];
 for(const entry of invoke.auth) {
  if(entry.credentials.type==='sorobanCredentialsSourceAccount') auth.push(entry);
  else {
   assert(signer,'Unexpected non-source authorization');
   auth.push(await authorizeEntry(entry,signer,simulation.latestLedger+25,Networks.TESTNET,signer.publicKey()));
  }
 }
 const rebuilt = rpc.assembleTransaction(raw,simulation).clearOperations()
  .addOperation(Operation.invokeHostFunction({func:invoke.func,auth})).build();
 rebuilt.sign(rich);
 const sent = await rpcServer.sendTransaction(rebuilt);
 if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') throw Error('RPC refused transaction '+sent.status+' '+(sent.errorResult?.result?.type??''));
 for(let i=0;i<75;i++) {
  const tx = await rpcServer.getTransaction(sent.hash);
  if(tx.status==='FAILED') throw Error('Included failure '+sent.hash);
  if(tx.status==='SUCCESS') {console.log('Testnet success',sent.hash); return {hash:sent.hash,value:tx.returnValue&&scValToNative(tx.returnValue)};}
  await delay(1250);
 }
 throw Error('Check transaction before retry: '+sent.hash);
}
const invoke=(cid,fn,...args)=>new Contract(cid).call(fn,...args);
const read = async (cid,fn,...args)=>{
 const [,sim] = await simulate(invoke(cid,fn,...args));
 assert(rpc.Api.isSimulationSuccess(sim),'Read simulation failed: '+(sim.error??fn));
 return scValToNative(sim.result.retval);
};
async function balances(who){
 const expected = who.publicKey();
 // RPC validates execution. Horizon also has to ingest the public ledger.
 for(let i=0;i<16;i++) {
  let a;
  try { a=await horizon.loadAccount(expected); } catch(e){if (e.response?.status!==404) throw e;}
  if (a) return {xlm:a.balances.find(b=>b.asset_type==='native').balance,
   asset:a.balances.find(b=>b.asset_code===testDollar.code&&b.asset_issuer===rich.publicKey())?.balance??null};
  await delay(1500);
 }
 throw Error('Horizon has not indexed the test account.');
}
const funded=await fetch('https://friendbot.stellar.org/?addr='+rich.publicKey(),{signal:AbortSignal.timeout(25000)});
assert(funded.ok,'Friendbot HTTP '+funded.status);
const create=build(await horizon.loadAccount(rich.publicKey()),...[fresh,retry].map(x=>Operation.createAccount({destination:x.publicKey(),startingBalance:'1'})));
create.sign(rich);
const setup=(await horizon.submitTransaction(create)).hash;
console.log('Testnet accounts created',setup);
for(let i=0;i<25;i++){
 try { await rpcServer.getAccount(retry.publicKey()); break; }
 catch(e){ if(i===24||!String(e.message).startsWith('Account not found')) throw e; await delay(1250); }
}

for(const asset of [testDollar,Asset.native()]) {
 const op=Operation.createStellarAssetContract({asset});
 if(asset.isNative()){
  const [, sim]=await simulate(invoke(xlm,'balance',addr(rich)));
  if(rpc.Api.isSimulationSuccess(sim)) continue;
 }
 await submit(op);
}
async function deploy(name,args){
 const hashResult=await submit(Operation.uploadContractWasm({wasm:await wasm(name)}));
 assert(hashResult.value instanceof Uint8Array,'Wasm hash is missing');
 const deployed=await submit(Operation.createCustomContract({
  address:new Address(rich.publicKey()),wasmHash:hashResult.value,constructorArgs:args}));
 return {contract:deployed.value, deployment:deployed.hash, wasm:hex(hashResult.value)};
}
const fixture=await deploy('reward_fixture',[addr(rich),addr(dollars)]);
const router=await deploy('router',[addr(fixture.contract),addr(dollars),addr(xlm),addr(rich)]);
await submit(invoke(fixture.contract,'grant',addr(fresh),num(payout)));
await submit(invoke(fixture.contract,'grant',addr(retry),num(payout)));
await submit(invoke(dollars,'mint',addr(fixture.contract),num(payout)));
const [,withoutTrust]=await simulate(invoke(fixture.contract,'claim',addr(fresh)));
assert(rpc.Api.isSimulationError(withoutTrust),'direct invocation should fail without trustline');
const success=await submit(invoke(router.contract,'claim',addr(fresh),num(reserve)),fresh);
assert.equal(success.value,payout);
const noFundsBefore=await balances(retry);
const [,noFunds] = await simulate(invoke(router.contract,'claim',addr(retry),num(reserve)));
assert(rpc.Api.isSimulationError(noFunds),'unfunded fixture must fail');
assert.deepEqual(await balances(retry),noFundsBefore);
assert.equal(await read(fixture.contract,'pending',addr(retry)),payout);
await submit(invoke(dollars,'mint',addr(fixture.contract),num(payout)));
const recovered=await submit(invoke(router.contract,'claim',addr(retry),num(reserve)),retry);
assert.equal(recovered.value,payout);
const [,repeat]=await simulate(invoke(router.contract,'claim',addr(fresh),num(reserve)));
assert(rpc.Api.isSimulationError(repeat),'repeat should fail without a pending allocation');
for(const person of [fresh,retry]){
 assert.equal(await read(fixture.contract,'pending',addr(person)),0n);
 for(let i=0;i<20;i++){
  if ((await balances(person)).asset==='30.0000000') break;
  await delay(1250);
 }
 assert.deepEqual(await balances(person),{xlm:'1.5000000',asset:'30.0000000'});
}
const evidence={network:'testnet',token:{code:'DEMOUSD',issuer:rich.publicKey(),contract:dollars},
 fixture,router,setup,success:success.hash,recovered:recovered.hash,
 scenarios:{missingTrustline:'simulation rejected',noPayoutInventory:'simulation rejected; not submitted',repeat:'simulation rejected'},
 recipients:[fresh.publicKey(),retry.publicKey()]};
await writeFile('soroban-evidence.json',JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(evidence,null,2));
