import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const base = 'https://horizon-testnet.stellar.org';
const proof = JSON.parse(await readFile(new URL('./examples/verified-soroban.json',import.meta.url)));
const baseline = JSON.parse(await readFile(new URL('./examples/verified-classic.json',import.meta.url)));
assert.match(proof.router.contract,/^C[A-Z2-7]{55}$/);
for (const [label, hash, expected] of [
  ['Classic over-limit rollback', baseline.rollback.hash, false],
  ['Classic payment', baseline.success.hash, true],
  ['Soroban router deployment',proof.router.deployment,true],
  ['Soroban first claim',proof.success,true],
  ['Soroban recovered claim',proof.recovered,true],
]) {
  assert.match(hash,/^[a-f0-9]{64}$/);
  const response=await fetch(base+'/transactions/'+hash,{signal:AbortSignal.timeout(20000)});
  if (!response.ok) throw Error(label+': Horizon '+response.status+' (testnet history may expire)');
  const tx=await response.json();
  assert.equal(tx.hash,hash);
  assert.equal(tx.successful,expected);
  console.log(label, tx.ledger, tx.hash);
}
