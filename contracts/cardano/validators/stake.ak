//// Auto-stake: a per-vault staking credential so the locked ADA earns
//// Cardano staking rewards — and the rewards can ONLY flow back into the
//// same vault, where they vest on the vault's schedule ("savings that grow
//// while they wait").
////
//// Carried over from our L1's pooled-staking / auto-stake-on-claim ideas,
//// re-built on Cardano's native liquid staking (delegated ADA never leaves
//// the vault; there is no lock-up and no slashing on Cardano).
////
//// Parameters (one script hash per vault):
////   vault_hash     — script hash of validators/vault.ak
////   receipt_policy — the vault's receipt NFT policy
////   vault_id       — the vault id (receipt asset name)
////
//// The vault address = Script(vault_hash) payment + Script(this) staking.
//// The parameters are public, so anyone can recompute this hash off-chain and
//// confirm that a vault's staking credential belongs to that vault only.

use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/interval
use cardano/address.{Address, Credential, Script}
use cardano/assets.{PolicyId}
use cardano/certificate.{
  Certificate, DelegateCredential, RegisterAndDelegateCredential,
  RegisterCredential, UnregisterCredential,
}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use kawacha/types.{VaultDatum}

validator stake(
  vault_hash: ScriptHash,
  receipt_policy: PolicyId,
  vault_id: ByteArray,
) {
  /// Registration is free for anyone (the sender pays the deposit).
  /// Choosing or changing the stake pool requires the receipt NFT holder —
  /// the beneficiary (or the parent holding the card) picks the pool.
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      RegisterAndDelegateCredential { .. } ->
        holds_receipt(self, receipt_policy, vault_id)
      DelegateCredential { .. } -> holds_receipt(self, receipt_policy, vault_id)
      UnregisterCredential { .. } ->
        holds_receipt(self, receipt_policy, vault_id)
      _ -> False
    }
  }

  /// Rewards may be withdrawn only into this same vault: the transaction must
  /// spend the vault and recreate it holding at least `rewards` more lovelace.
  /// The vault's own TopUp rule then adds them to the schedule total.
  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Some(rewards) = withdrawal_amount(self, account)
    let is_vault = fn(o: Output) {
      when (o.address.payment_credential, o.datum) is {
        (Script(h), InlineDatum(raw)) ->
          if h == vault_hash {
            expect d: VaultDatum = raw
            d.vault_id == vault_id
          } else {
            False
          }
        _ -> False
      }
    }
    expect [vin] = list.filter(self.inputs, fn(i) { is_vault(i.output) })
    expect [vout] = list.filter(self.outputs, is_vault)
    and {
      rewards >= 0,
      vout.address == vin.output.address,
      assets.lovelace_of(vout.value) >= assets.lovelace_of(vin.output.value) + rewards,
    }
  }

  else(_) {
    fail
  }
}

/// The receipt NFT is spent (its holder is present) — or minted in this very
/// transaction, so a new vault can register AND delegate at creation.
fn holds_receipt(
  self: Transaction,
  receipt_policy: PolicyId,
  vault_id: ByteArray,
) -> Bool {
  or {
    list.any(
      self.inputs,
      fn(i) {
        assets.quantity_of(i.output.value, receipt_policy, vault_id) == 1
      },
    ),
    assets.quantity_of(self.mint, receipt_policy, vault_id) == 1,
  }
}

fn withdrawal_amount(self: Transaction, account: Credential) -> Option<Int> {
  list.find_map(
    self.withdrawals,
    fn(Pair(c, amount)) {
      if c == account {
        Some(amount)
      } else {
        None
      }
    },
  )
}

// ---------------------------------------------------------------- tests

const vh = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const sh = #"5555555555555555555555555555555555555555555555555555555555"

const rp = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const vid = #"f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2f2"

const pool = #"9999999999999999999999999999999999999999999999999999999999"

fn vault_addr() -> Address {
  address.from_script(vh) |> address.with_delegation_script(sh)
}

fn vd() -> VaultDatum {
  VaultDatum {
    receipt_policy: rp,
    vault_id: vid,
    asset_policy: #"",
    asset_name: #"",
    total: 100_000_000,
    released: 0,
    tranche: 10_000_000,
    start_ms: 0,
    period_ms: 1000,
    mode: 0,
    guardians: [],
    guardian_threshold: 0,
    attesters: [],
    threshold: 0,
    beneficiary_tag: #"",
  }
}

fn at_vault(d: VaultDatum, lovelace: Int) -> Output {
  Output {
    address: vault_addr(),
    value: assets.from_lovelace(lovelace),
    datum: InlineDatum(d),
    reference_script: None,
  }
}

fn vin() -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: #"0101010101010101010101010101010101010101010101010101010101010101",
      output_index: 0,
    },
    output: at_vault(vd(), 102_000_000),
  }
}

fn receipt_in() -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: #"0202020202020202020202020202020202020202020202020202020202020202",
      output_index: 0,
    },
    output: Output {
      address: address.from_verification_key(
        #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      ),
      value: assets.add(assets.from_lovelace(2_000_000), rp, vid, 1),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn reward_tx(out_lovelace: Int, rewards: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [vin()],
    outputs: [
      at_vault(
        VaultDatum { ..vd(), total: 100_000_000 + rewards },
        out_lovelace,
      ),
    ],
    withdrawals: [Pair(Script(sh), rewards)],
    validity_range: interval.everything,
  }
}

test rewards_compound_into_the_vault() {
  // 1.25 ADA of staking rewards withdrawn and added to the same vault.
  stake.withdraw(
    vh,
    rp,
    vid,
    Void,
    Script(sh),
    reward_tx(103_250_000, 1_250_000),
  )
}

test rewards_cannot_be_taken_out_fails() fail {
  // Withdraw 1.25 ADA but the vault value does not grow by it.
  stake.withdraw(
    vh,
    rp,
    vid,
    Void,
    Script(sh),
    reward_tx(102_000_000, 1_250_000),
  )
}

test rewards_need_the_vault_in_the_tx_fails() fail {
  stake.withdraw(
    vh,
    rp,
    vid,
    Void,
    Script(sh),
    Transaction { ..reward_tx(103_250_000, 1_250_000), inputs: [] },
  )
}

test anyone_can_register_the_staking_key() {
  stake.publish(
    vh,
    rp,
    vid,
    Void,
    RegisterCredential { credential: Script(sh), deposit: Never },
    placeholder,
  )
}

test receipt_holder_chooses_the_stake_pool() {
  stake.publish(
    vh,
    rp,
    vid,
    Void,
    DelegateCredential {
      credential: Script(sh),
      delegate: certificate.DelegateBlockProduction { stake_pool: pool },
    },
    Transaction { ..placeholder, inputs: [receipt_in()] },
  )
}

test stranger_cannot_redelegate_fails() fail {
  stake.publish(
    vh,
    rp,
    vid,
    Void,
    DelegateCredential {
      credential: Script(sh),
      delegate: certificate.DelegateBlockProduction { stake_pool: pool },
    },
    placeholder,
  )
}

test new_vault_delegates_at_creation() {
  stake.publish(
    vh,
    rp,
    vid,
    Void,
    RegisterAndDelegateCredential {
      credential: Script(sh),
      delegate: certificate.DelegateBlockProduction { stake_pool: pool },
      deposit: 2_000_000,
    },
    Transaction { ..placeholder, mint: assets.from_asset(rp, vid, 1) },
  )
}
