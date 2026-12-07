//// Receipt NFT policy — a one-shot minting policy that creates the
//// beneficiary's "claim ticket" and, in the same transaction, checks that the
//// new vault is WELL-FORMED (bad schedules rejected at creation, never later —
//// the same "validate at genesis" rule our L1 applies to locked allocations).
////
//// Parameters:
////   vault_hash — script hash of validators/vault.ak
////   seed       — a UTxO the creator spends; makes the policy single-use
////
//// Receipt asset name (= vault id) = blake2b_256(seed.tx_id || u16(seed.index))

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash, blake2b_256}
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use kawacha/council
use kawacha/money
use kawacha/types.{
  BurnReceipt, Guardian, MintReceipt, ReceiptAction, VaultDatum,
}

pub fn vault_id_for(seed: OutputReference) -> ByteArray {
  blake2b_256(
    bytearray.concat(
      seed.transaction_id,
      bytearray.from_int_big_endian(seed.output_index, 2),
    ),
  )
}

validator receipt(vault_hash: ScriptHash, seed: OutputReference) {
  mint(action: ReceiptAction, policy_id: PolicyId, self: Transaction) {
    let minted = dict.to_pairs(assets.tokens(self.mint, policy_id))
    when action is {
      MintReceipt -> {
        let name = vault_id_for(seed)
        and {
          list.any(self.inputs, fn(i) { i.output_reference == seed }),
          minted == [Pair(name, 1)],
          list.any(
            self.outputs,
            fn(o) {
              when (o.address.payment_credential, o.datum) is {
                (Script(h), InlineDatum(raw)) ->
                  if h == vault_hash {
                    expect d: VaultDatum = raw
                    well_formed(
                      d,
                      policy_id,
                      name,
                      money.amount_of(o.value, d.asset_policy, d.asset_name),
                    )
                  } else {
                    False
                  }
                _ -> False
              }
            },
          ),
        }
      }
      BurnReceipt -> list.all(minted, fn(Pair(_, q)) { q < 0 })
    }
  }

  else(_) {
    fail
  }
}

fn well_formed(
  d: VaultDatum,
  policy_id: PolicyId,
  name: ByteArray,
  held: Int,
) -> Bool {
  let n = list.length(d.guardians)
  and {
    d.receipt_policy == policy_id,
    d.vault_id == name,
    d.released == 0,
    d.total > 0,
    money.valid_asset(d.asset_policy, d.asset_name),
    held >= d.total,
    d.tranche > 0,
    d.period_ms > 0,
    d.mode == 0 || d.mode == 1,
    // guardian council: either none (irrevocable) or a sane m-of-n
    n <= council.max_guardians,
    if n == 0 {
      d.guardian_threshold == 0
    } else {
      and {
        d.guardian_threshold >= 1,
        d.guardian_threshold <= n,
        d.guardian_threshold <= council.max_threshold,
      }
    },
    list.all(
      d.guardians,
      fn(g) {
        and {
          g.next_leaf == 0,
          g.height >= 1,
          g.height <= 16,
          bytearray.length(g.root) == 32,
          bytearray.length(g.seed) == 32,
        }
      },
    ),
    d.threshold >= 0,
    d.threshold <= list.length(d.attesters),
    list.all(d.attesters, fn(k) { bytearray.length(k) == 32 }),
  }
}

// ---------------------------------------------------------------- tests

const vh = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const pid = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

fn seed_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"0404040404040404040404040404040404040404040404040404040404040404",
    output_index: 3,
  }
}

fn good(name: ByteArray) -> VaultDatum {
  VaultDatum {
    receipt_policy: pid,
    vault_id: name,
    asset_policy: #"",
    asset_name: #"",
    total: 100_000_000,
    released: 0,
    tranche: 10_000_000,
    start_ms: 0,
    period_ms: 2_592_000_000,
    mode: 0,
    guardians: [
      Guardian {
        root: #"0000000000000000000000000000000000000000000000000000000000000000",
        seed: #"0000000000000000000000000000000000000000000000000000000000000000",
        height: 8,
        next_leaf: 0,
      },
    ],
    guardian_threshold: 1,
    attesters: [],
    threshold: 0,
    beneficiary_tag: #"",
  }
}

fn create_tx(d: VaultDatum, lovelace: Int) -> Transaction {
  let name = vault_id_for(seed_ref())
  Transaction {
    ..transaction.placeholder,
    inputs: [
      transaction.Input {
        output_reference: seed_ref(),
        output: transaction.Output {
          address: address.from_verification_key(
            #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
          ),
          value: assets.from_lovelace(200_000_000),
          datum: transaction.NoDatum,
          reference_script: None,
        },
      },
    ],
    outputs: [
      transaction.Output {
        address: address.from_script(vh),
        value: assets.from_lovelace(lovelace),
        datum: InlineDatum(d),
        reference_script: None,
      },
    ],
    mint: assets.from_asset(pid, name, 1),
    validity_range: interval.everything,
  }
}

test mint_receipt_for_well_formed_vault() {
  let name = vault_id_for(seed_ref())
  receipt.mint(
    vh,
    seed_ref(),
    MintReceipt,
    pid,
    create_tx(good(name), 102_000_000),
  )
}

test mint_rejects_underfunded_vault() fail {
  let name = vault_id_for(seed_ref())
  receipt.mint(
    vh,
    seed_ref(),
    MintReceipt,
    pid,
    create_tx(good(name), 50_000_000),
  )
}

test mint_rejects_prereleased_vault() fail {
  let name = vault_id_for(seed_ref())
  receipt.mint(
    vh,
    seed_ref(),
    MintReceipt,
    pid,
    create_tx(VaultDatum { ..good(name), released: 1 }, 102_000_000),
  )
}

test mint_rejects_impossible_threshold() fail {
  let name = vault_id_for(seed_ref())
  receipt.mint(
    vh,
    seed_ref(),
    MintReceipt,
    pid,
    create_tx(VaultDatum { ..good(name), threshold: 1 }, 102_000_000),
  )
}

test vault_id_matches_typescript_offchain() {
  // Same value offchain/src/vault.ts `vaultIdFor('04'.repeat(32), 3)` returns.
  vault_id_for(seed_ref()) == #"1898d2ff2487e4fc73336d0c607fd407ec569770208aa8d1b243c86484ac0bc4"
}

test mint_rejects_threshold_above_council() fail {
  let name = vault_id_for(seed_ref())
  receipt.mint(
    vh,
    seed_ref(),
    MintReceipt,
    pid,
    create_tx(VaultDatum { ..good(name), guardian_threshold: 2 }, 102_000_000),
  )
}

test mint_accepts_irrevocable_vault() {
  let name = vault_id_for(seed_ref())
  receipt.mint(
    vh,
    seed_ref(),
    MintReceipt,
    pid,
    create_tx(
      VaultDatum { ..good(name), guardians: [], guardian_threshold: 0 },
      102_000_000,
    ),
  )
}

// ---- dollar vaults -------------------------------------------------------

fn usd_tx(d: VaultDatum, dollars: Int) -> Transaction {
  let tx = create_tx(d, 2_000_000)
  expect [o] = tx.outputs
  Transaction {
    ..tx,
    outputs: [
      transaction.Output {
        ..o,
        value: assets.add(o.value, d.asset_policy, d.asset_name, dollars),
      },
    ],
  }
}

fn usd_good(name: ByteArray) -> VaultDatum {
  VaultDatum {
    ..good(name),
    asset_policy: #"c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad",
    asset_name: #"0014df105553444d",
  }
}

test mint_receipt_for_dollar_vault() {
  let name = vault_id_for(seed_ref())
  let d = usd_good(name)
  receipt.mint(vh, seed_ref(), MintReceipt, pid, usd_tx(d, d.total))
}

test mint_rejects_dollar_vault_funded_with_ada_fails() fail {
  // 100 ADA is not 100 dollars.
  let name = vault_id_for(seed_ref())
  let d = usd_good(name)
  receipt.mint(vh, seed_ref(), MintReceipt, pid, create_tx(d, 200_000_000))
}

test mint_rejects_malformed_asset_fails() fail {
  let name = vault_id_for(seed_ref())
  let d = VaultDatum { ..usd_good(name), asset_policy: #"c48c" }
  receipt.mint(vh, seed_ref(), MintReceipt, pid, usd_tx(d, d.total))
}
