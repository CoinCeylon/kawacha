//// Kawacha vault — a time-release savings box that is:
////   * quantum-safe where it matters: the guardian's long-lived control key
////     is an XMSS hash-based key verified on-chain (lib/kawacha/xmss.ak);
////   * privacy-gated: monthly claims can require proof (made privately on
////     Midnight) that the beneficiary is still eligible, e.g. enrolled;
////   * fair by construction: vesting is a pure function of time, claim
////     frequency cannot extract more, and the ledger holds the one-time-key
////     counter so a quantum-safe key can never be reused.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash, verify_ed25519_signature}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Script, VerificationKey}
use cardano/assets
use cardano/transaction.{InlineDatum, Input, Output, OutputReference, Transaction}
use kawacha/intent
use kawacha/types.{
  Attestation, Claim, GuardianCancel, GuardianRotate, TopUp, VaultAction,
  VaultDatum,
}
use kawacha/vesting
use kawacha/vectors as v
use kawacha/xmss.{PqSignature}

validator vault {
  spend(
    datum: Option<VaultDatum>,
    action: VaultAction,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(d) = datum
    expect Some(own_input) =
      list.find(self.inputs, fn(i) { i.output_reference == own_ref })
    let own_address = own_input.output.address
    let own_lovelace = assets.lovelace_of(own_input.output.value)

    // Anti double-satisfaction: exactly one vault input per transaction, so
    // one continuing output can never be counted for two vaults.
    expect
      list.count(
        self.inputs,
        fn(i) { i.output.address.payment_credential == own_address.payment_credential },
      ) == 1

    let continuing =
      list.filter(self.outputs, fn(o) { o.address == own_address })

    when action is {
      Claim { attestations } -> {
        let now = lower_bound_ms(self)
        let vested =
          vesting.vested_at(
            d.total,
            d.tranche,
            d.start_ms,
            d.period_ms,
            d.mode,
            now,
          )
        let amount = vested - d.released
        let period = vesting.period_index(d.start_ms, d.period_ms, now)
        and {
          amount > 0,
          holds_receipt(self, d),
          eligibility_ok(d, period, attestations),
          if vested >= d.total {
            // Fully paid: the vault closes, nothing may stay locked.
            continuing == []
          } else {
            pays_continuing(
              continuing,
              VaultDatum { ..d, released: vested },
              own_lovelace - amount,
            )
          },
        }
      }

      TopUp ->
        when continuing is {
          [out] -> {
            let added = assets.lovelace_of(out.value) - own_lovelace
            and {
              added > 0,
              datum_of(out) == VaultDatum { ..d, total: d.total + added },
            }
          }
          _ -> False
        }

      GuardianCancel { dest, sig } -> {
        let now = lower_bound_ms(self)
        let vested =
          vesting.vested_at(
            d.total,
            d.tranche,
            d.start_ms,
            d.period_ms,
            d.mode,
            now,
          )
        let unvested = d.total - vested
        let closing = vested <= d.released
        and {
          d.pq_height > 0,
          xmss.verify(
            d.pq_root,
            d.pq_seed,
            d.pq_height,
            d.pq_next_leaf,
            intent.cancel_intent(d.vault_id, dest),
            sig,
          ),
          if closing {
            and {
              continuing == [],
              paid_to(self, dest) >= own_lovelace,
            }
          } else {
            and {
              unvested > 0,
              paid_to(self, dest) >= unvested,
              // Vested-but-unclaimed money stays for the beneficiary.
              pays_continuing(
                continuing,
                VaultDatum {
                  ..d,
                  total: vested,
                  pq_next_leaf: d.pq_next_leaf + 1,
                },
                own_lovelace - unvested,
              ),
            }
          },
        }
      }

      GuardianRotate { new_root, new_seed, new_height, sig } -> and {
          d.pq_height > 0,
          new_height >= 1,
          new_height <= 16,
          bytearray.length(new_root) == 32,
          bytearray.length(new_seed) == 32,
          xmss.verify(
            d.pq_root,
            d.pq_seed,
            d.pq_height,
            d.pq_next_leaf,
            intent.rotate_intent(d.vault_id, new_root, new_seed, new_height),
            sig,
          ),
          pays_continuing(
            continuing,
            VaultDatum {
              ..d,
              pq_root: new_root,
              pq_seed: new_seed,
              pq_height: new_height,
              pq_next_leaf: 0,
            },
            own_lovelace,
          ),
        }
    }
  }

  else(_) {
    fail
  }
}

/// "Now" is the transaction's validity lower bound: the ledger guarantees the
/// real time is at or after it, so a claim can never pull tomorrow's tranche.
fn lower_bound_ms(self: Transaction) -> Int {
  expect Finite(t) = self.validity_range.lower_bound.bound_type
  t
}

fn datum_of(out: Output) -> VaultDatum {
  expect InlineDatum(raw) = out.datum
  expect d: VaultDatum = raw
  d
}

fn pays_continuing(
  continuing: List<Output>,
  expected: VaultDatum,
  min_lovelace: Int,
) -> Bool {
  when continuing is {
    [out] -> and {
        datum_of(out) == expected,
        assets.lovelace_of(out.value) >= min_lovelace,
        out.reference_script == None,
      }
    _ -> False
  }
}

/// The receipt NFT must be spent in this transaction (its holder signs for it
/// with their own wallet and may send it straight back to themselves).
fn holds_receipt(self: Transaction, d: VaultDatum) -> Bool {
  list.any(
    self.inputs,
    fn(i) {
      assets.quantity_of(i.output.value, d.receipt_policy, d.vault_id) == 1
    },
  )
}

/// k-of-n Ed25519 attestations for (vault, period), strictly increasing
/// attester indexes so no signature counts twice.
fn eligibility_ok(d: VaultDatum, period: Int, atts: List<Attestation>) -> Bool {
  if d.threshold == 0 {
    True
  } else {
    let msg = intent.eligibility_message(d.vault_id, period)
    let (valid, _) =
      list.foldl(
        atts,
        (0, -1),
        fn(a, acc) {
          let (count, last) = acc
          expect a.index > last
          expect Some(key) = list.at(d.attesters, a.index)
          expect verify_ed25519_signature(key, msg, a.signature)
          (count + 1, a.index)
        },
      )
    valid >= d.threshold
  }
}

fn paid_to(self: Transaction, dest: VerificationKeyHash) -> Int {
  list.foldl(
    self.outputs,
    0,
    fn(o, acc) {
      when o.address.payment_credential is {
        VerificationKey(h) ->
          if h == dest {
            acc + assets.lovelace_of(o.value)
          } else {
            acc
          }
        Script(_) -> acc
      }
    },
  )
}

// ---------------------------------------------------------------------------
// End-to-end tests: full simulated transactions against the real validator.
// Signatures come from the TypeScript signer (lib/kawacha/vectors.ak).
// ---------------------------------------------------------------------------


const ada = 1_000_000

const vault_hash = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const receipt_policy = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const beneficiary = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const period_ms = 10_000

const start_ms = 1_000

fn base_datum() -> VaultDatum {
  VaultDatum {
    receipt_policy,
    vault_id: v.vault_id,
    total: 360 * ada,
    released: 0,
    tranche: 100 * ada,
    start_ms,
    period_ms,
    mode: 0,
    pq_root: v.guardian_root_h4,
    pq_seed: v.guardian_seed,
    pq_height: 4,
    pq_next_leaf: 0,
    attesters: v.attester_keys,
    threshold: 2,
    beneficiary_tag: #"7461677461677461677461677461677461677461677461677461677461677461",
  }
}

fn own_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"0101010101010101010101010101010101010101010101010101010101010101",
    output_index: 0,
  }
}

fn vault_out(d: VaultDatum, lovelace: Int) -> Output {
  Output {
    address: address.from_script(vault_hash),
    value: assets.from_lovelace(lovelace),
    datum: InlineDatum(d),
    reference_script: None,
  }
}

fn vault_input(d: VaultDatum) -> Input {
  // 360 ADA scheduled + 2 ADA min-UTxO reserve
  Input { output_reference: own_ref(), output: vault_out(d, 362 * ada) }
}

fn receipt_input() -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: #"0202020202020202020202020202020202020202020202020202020202020202",
      output_index: 1,
    },
    output: Output {
      address: address.from_verification_key(beneficiary),
      value: assets.add(assets.from_lovelace(2 * ada), receipt_policy, v.vault_id, 1),
      datum: transaction.NoDatum,
      reference_script: None,
    },
  }
}

fn pay(pkh: ByteArray, lovelace: Int) -> Output {
  Output {
    address: address.from_verification_key(pkh),
    value: assets.from_lovelace(lovelace),
    datum: transaction.NoDatum,
    reference_script: None,
  }
}

/// Inside period 2: three tranches (300 ADA) vested.
const now_p2 = start_ms + 2 * period_ms + 5

fn two_attestations() -> List<Attestation> {
  [
    Attestation { index: 0, signature: v.attest_sig_0 },
    Attestation { index: 2, signature: v.attest_sig_2 },
  ]
}

fn claim_tx(atts_inputs: List<Input>, outputs: List<Output>) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: atts_inputs,
    outputs: outputs,
    validity_range: interval.after(now_p2),
  }
}

test claim_with_privacy_attestations_succeeds() {
  let d = base_datum()
  let tx =
    claim_tx(
      [vault_input(d), receipt_input()],
      [vault_out(VaultDatum { ..d, released: 300 * ada }, 62 * ada), pay(beneficiary, 300 * ada)],
    )
  vault.spend(Some(d), Claim { attestations: two_attestations() }, own_ref(), tx)
}

test claim_without_receipt_nft_fails() fail {
  let d = base_datum()
  let tx =
    claim_tx(
      [vault_input(d)],
      [vault_out(VaultDatum { ..d, released: 300 * ada }, 62 * ada)],
    )
  vault.spend(Some(d), Claim { attestations: two_attestations() }, own_ref(), tx)
}

test claim_with_too_few_attestations_fails() fail {
  let d = base_datum()
  let tx =
    claim_tx(
      [vault_input(d), receipt_input()],
      [vault_out(VaultDatum { ..d, released: 300 * ada }, 62 * ada)],
    )
  vault.spend(
    Some(d),
    Claim { attestations: [Attestation { index: 0, signature: v.attest_sig_0 }] },
    own_ref(),
    tx,
  )
}

test claim_duplicate_attestation_fails() fail {
  let d = base_datum()
  let tx =
    claim_tx(
      [vault_input(d), receipt_input()],
      [vault_out(VaultDatum { ..d, released: 300 * ada }, 62 * ada)],
    )
  vault.spend(
    Some(d),
    Claim {
      attestations: [
        Attestation { index: 0, signature: v.attest_sig_0 },
        Attestation { index: 0, signature: v.attest_sig_0 },
      ],
    },
    own_ref(),
    tx,
  )
}

test claim_more_than_vested_fails() fail {
  let d = base_datum()
  // Tries to leave only 2 ADA (i.e. take 360) while only 300 is vested.
  let tx =
    claim_tx(
      [vault_input(d), receipt_input()],
      [vault_out(VaultDatum { ..d, released: 300 * ada }, 2 * ada)],
    )
  vault.spend(Some(d), Claim { attestations: two_attestations() }, own_ref(), tx)
}

test claim_cannot_rewrite_schedule_fails() fail {
  let d = base_datum()
  // Lies about `released` to unlock more later.
  let tx =
    claim_tx(
      [vault_input(d), receipt_input()],
      [vault_out(VaultDatum { ..d, released: 100 * ada }, 62 * ada)],
    )
  vault.spend(Some(d), Claim { attestations: two_attestations() }, own_ref(), tx)
}

test claim_two_vaults_one_output_fails() fail {
  let d = base_datum()
  let second =
    Input {
      output_reference: OutputReference { ..own_ref(), output_index: 7 },
      output: vault_out(d, 362 * ada),
    }
  let tx =
    claim_tx(
      [vault_input(d), second, receipt_input()],
      [vault_out(VaultDatum { ..d, released: 300 * ada }, 62 * ada)],
    )
  vault.spend(Some(d), Claim { attestations: two_attestations() }, own_ref(), tx)
}

test claim_final_tranche_closes_vault() {
  let d = VaultDatum { ..base_datum(), threshold: 0, released: 300 * ada }
  let tx =
    Transaction {
      ..transaction.placeholder,
      inputs: [vault_input(d), receipt_input()],
      outputs: [pay(beneficiary, 62 * ada)],
      validity_range: interval.after(start_ms + 3 * period_ms),
    }
  vault.spend(Some(d), Claim { attestations: [] }, own_ref(), tx)
}

test topup_extends_schedule() {
  let d = base_datum()
  let tx =
    Transaction {
      ..transaction.placeholder,
      inputs: [vault_input(d)],
      outputs: [vault_out(VaultDatum { ..d, total: 410 * ada }, 412 * ada)],
    }
  vault.spend(Some(d), TopUp, own_ref(), tx)
}

test topup_cannot_change_guardian_fails() fail {
  let d = base_datum()
  let tx =
    Transaction {
      ..transaction.placeholder,
      inputs: [vault_input(d)],
      outputs: [
        vault_out(VaultDatum { ..d, total: 410 * ada, pq_root: #"00" }, 412 * ada),
      ],
    }
  vault.spend(Some(d), TopUp, own_ref(), tx)
}

fn cancel_sig() -> PqSignature {
  PqSignature { leaf: 0, wots: v.cancel_sig_wots, auth_path: v.cancel_sig_path }
}

test guardian_quantum_safe_cancel_succeeds() {
  let d = base_datum()
  let tx =
    claim_tx(
      [vault_input(d)],
      [
        vault_out(VaultDatum { ..d, total: 300 * ada, pq_next_leaf: 1 }, 302 * ada),
        pay(v.cancel_dest, 60 * ada),
      ],
    )
  vault.spend(Some(d), GuardianCancel { dest: v.cancel_dest, sig: cancel_sig() }, own_ref(), tx)
}

test guardian_cancel_redirected_to_thief_fails() fail {
  let d = base_datum()
  let thief = #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
  let tx =
    claim_tx(
      [vault_input(d)],
      [
        vault_out(VaultDatum { ..d, total: 300 * ada, pq_next_leaf: 1 }, 302 * ada),
        pay(thief, 60 * ada),
      ],
    )
  vault.spend(Some(d), GuardianCancel { dest: thief, sig: cancel_sig() }, own_ref(), tx)
}

test guardian_cancel_must_advance_leaf_fails() fail {
  let d = base_datum()
  let tx =
    claim_tx(
      [vault_input(d)],
      [
        vault_out(VaultDatum { ..d, total: 300 * ada, pq_next_leaf: 0 }, 302 * ada),
        pay(v.cancel_dest, 60 * ada),
      ],
    )
  vault.spend(Some(d), GuardianCancel { dest: v.cancel_dest, sig: cancel_sig() }, own_ref(), tx)
}

test irrevocable_vault_has_no_guardian_fails() fail {
  let d = VaultDatum { ..base_datum(), pq_height: 0 }
  let tx =
    claim_tx(
      [vault_input(d)],
      [
        vault_out(VaultDatum { ..d, total: 300 * ada, pq_next_leaf: 1 }, 302 * ada),
        pay(v.cancel_dest, 60 * ada),
      ],
    )
  vault.spend(Some(d), GuardianCancel { dest: v.cancel_dest, sig: cancel_sig() }, own_ref(), tx)
}

test guardian_quantum_safe_rotate_succeeds() {
  let d = VaultDatum { ..base_datum(), pq_next_leaf: 1 }
  let tx =
    Transaction {
      ..transaction.placeholder,
      inputs: [vault_input(d)],
      outputs: [
        vault_out(
          VaultDatum {
            ..d,
            pq_root: v.rotate_new_root,
            pq_seed: v.rotate_new_seed,
            pq_height: 8,
            pq_next_leaf: 0,
          },
          362 * ada,
        ),
      ],
    }
  vault.spend(
    Some(d),
    GuardianRotate {
      new_root: v.rotate_new_root,
      new_seed: v.rotate_new_seed,
      new_height: 8,
      sig: PqSignature { leaf: 1, wots: v.rotate_sig_wots, auth_path: v.rotate_sig_path },
    },
    own_ref(),
    tx,
  )
}
