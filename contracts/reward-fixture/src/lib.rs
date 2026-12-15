#![no_std]
use soroban_sdk::{contract, contractimpl, contracttype, token, Address, Env};

#[contracttype]
#[derive(Clone)]
enum Key { Admin, Asset, Grant(Address) }
#[contract]
pub struct RewardFixture;
#[contractimpl]
impl RewardFixture {
    pub fn __constructor(env: Env, admin: Address, asset: Address) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::Asset, &asset);
    }
    pub fn asset(env: Env) -> Address {
        env.storage().instance().get(&Key::Asset).unwrap()
    }
    pub fn pending(env: Env, recipient: Address) -> i128 {
        env.storage().persistent().get(&Key::Grant(recipient)).unwrap_or(0)
    }
    pub fn grant(env: Env, recipient: Address, amount: i128) {
        let admin: Address = env.storage().instance().get(&Key::Admin).unwrap();
        admin.require_auth();
        assert!(amount > 0, "amount must be positive");
        env.storage().persistent().set(&Key::Grant(recipient),&amount);
    }
    pub fn claim(env: Env, recipient: Address) -> i128 {
        recipient.require_auth();
        let amount = Self::pending(env.clone(),recipient.clone());
        assert!(amount > 0, "no pending allocation");
        env.storage().persistent().remove(&Key::Grant(recipient.clone()));
        token::Client::new(&env,&Self::asset(env.clone()))
            .transfer(&env.current_contract_address(),&recipient,&amount);
        amount
    }
}
