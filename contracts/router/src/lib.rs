#![no_std]
use soroban_sdk::{contract, contractclient, contractimpl, contracttype, token, Address, Env, IntoVal, Symbol, Vec};

#[contractclient(name="RewardsClient")]
pub trait Rewards {
    fn asset(env: Env) -> Address;
    fn pending(env: Env, recipient: Address) -> i128;
    fn claim(env: Env, recipient: Address) -> i128;
}
#[contracttype]
#[derive(Clone)]
struct Config { reward: Address, asset: Address, xlm: Address, operator: Address }
#[contracttype]
#[derive(Clone)]
enum Key { Config, ReserveUsed(Address) }
#[contract]
pub struct FirstClaim;
#[contractimpl]
impl FirstClaim {
    pub fn __constructor(env: Env, reward: Address, asset: Address, xlm: Address, operator: Address) {
        assert!(reward != asset && asset != xlm, "invalid config");
        assert!(RewardsClient::new(&env,&reward).asset() == asset, "asset mismatch");
        env.storage().instance().set(&Key::Config,&Config{reward,asset,xlm,operator});
    }
    pub fn claim(env: Env, recipient: Address, reserve: i128) -> i128 {
        recipient.require_auth();
        assert!((0..=5_000_000).contains(&reserve), "reserve exceeds 0.5 XLM");
        let cfg: Config = env.storage().instance().get(&Key::Config).unwrap();
        let rewards = RewardsClient::new(&env,&cfg.reward);
        let amount = rewards.pending(&recipient);
        assert!(amount > 0, "no pending allocation");
        if reserve != 0 {
            let key = Key::ReserveUsed(recipient.clone());
            assert!(!env.storage().persistent().has(&key), "reserve already used");
            cfg.operator.require_auth();
            env.storage().persistent().set(&key,&true);
            token::Client::new(&env,&cfg.xlm).transfer(&cfg.operator,&recipient,&reserve);
        }
        let mut args = Vec::new(&env);
        args.push_back(recipient.clone().into_val(&env));
        env.invoke_contract::<()>(&cfg.asset,&Symbol::new(&env,"trust"),args);
        let paid = rewards.claim(&recipient);
        assert!(paid == amount, "unexpected payout");
        paid
    }
}
