//// Kawacha vault — a time-release savings box that is:
////   * quantum-safe where it matters: the long-lived control path is an
////     m-of-n council of XMSS hash-based keys verified on-chain;
////   * socially recoverable: lost recovery words are replaced by the council;
////   * privacy-gated: monthly claims can require a Midnight zero-knowledge
////     eligibility proof, relayed by k-of-n attesters;
////   * growing: the vault address carries a per-vault staking credential
////     (validators/stake.ak) so locked ADA earns Cardano staking rewards that
////     compound back in through TopUp;
////   * fair by construction: vesting is a pure function of time, claim
////     frequency cannot extract more, and every one-time-key counter is
////     ledger state.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash, verify_ed25519_signature}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Script, VerificationKey}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use kawacha/council
use kawacha/intent
use kawacha/money
use kawacha/types.{
  Attestation, Claim, Guardian, GuardianCancel, GuardianReplace, GuardianRotate,
  GuardianSig, TopUp, VaultAction, VaultDatum,
}
use kawacha/vectors as v
use kawacha/vesting
use kawacha/xmss.{PqSignature}

validator vault {
  spend(
    datum: Option<VaultDatum>,
    action: VaultAction,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(d) = datum
    expect Some(own_input) = list.find(
      self.inputs,
      fn(i) { i.output_reference == own_ref },
    )
    let own_address = own_input.output.address
    let own_lovelace = assets.lovelace_of(own_input.output.value)
    let own_amount = money.amount_of(
      own_input.output.value,
      d.asset_policy,
      d.asset_name,
    )

    // Anti double-satisfaction: exactly one vault input per transaction, so
    // one continuing output can never be counted for two vaults.
    expect
      list.count(
        self.inputs,
        fn(i) {
          i.output.address.payment_credential == own_address.payment_credential
        },
      ) == 1

    let continuing = list.filter(
      self.outputs,
      fn(o) { o.address == own_address },
    )

    when action is {
      Claim { attestations } -> {
        let now = lower_bound_ms(self)
        let vested = vested_now(d, now)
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
              own_amount - amount,
              own_lovelace,
            )
          },
        }
      }

      TopUp ->
        when continuing is {
          [out] -> {
            let added = money.amount_of(out.value, d.asset_policy, d.asset_name) - own_amount
            and {
              added > 0,
              money.reserve_kept(d.asset_policy, out.value, own_lovelace),
              out.reference_script == None,
              datum_of(out) == VaultDatum { ..d, total: d.total + added },
            }
          }
          _ -> False
        }

      GuardianCancel { dest, sigs } -> {
        let now = lower_bound_ms(self)
        let vested = vested_now(d, now)
        let unvested = d.total - vested
        let closing = vested <= d.released
        let guardians = council.approve(
          d.guardians,
          d.guardian_threshold,
          intent.cancel_intent(d.vault_id, dest),
          sigs,
        )
        // SECURITY: force the council check on EVERY path. A plain `let` is
        // lazy — the compiler inlines it into the only branch that uses it,
        // which silently skipped XMSS verification when closing the vault.
        // (Found by the Scalus emulator: closing cost 0.2e9 CPU, not 2.3e9.)
        expect list.length(guardians) == list.length(d.guardians)
        if closing {
          and {
            continuing == [],
            paid_to(self, dest, d) >= own_amount,
          }
        } else {
          and {
            unvested > 0,
            paid_to(self, dest, d) >= unvested,
            // Vested-but-unclaimed money stays for the beneficiary.
            pays_continuing(
              continuing,
              VaultDatum { ..d, total: vested, guardians },
              own_amount - unvested,
              own_lovelace,
            ),
          }
        }
      }

      GuardianRotate { index, new_root, new_seed, new_height, sig } -> {
        expect Some(g) = list.at(d.guardians, index)
        and {
          d.guardian_threshold > 0,
          key_ok(new_root, new_seed, new_height),
          xmss.verify(
            g.root,
            g.seed,
            g.height,
            g.next_leaf,
            intent.rotate_intent(
              d.vault_id,
              index,
              new_root,
              new_seed,
              new_height,
            ),
            sig,
          ),
          pays_continuing(
            continuing,
            VaultDatum {
              ..d,
              guardians: council.set_key(
                d.guardians,
                index,
                new_root,
                new_seed,
                new_height,
              ),
            },
            own_amount,
            own_lovelace,
          ),
        }
      }

      GuardianReplace { index, new_root, new_seed, new_height, sigs } -> {
        expect index >= 0 && index < list.length(d.guardians)
        let approved = council.approve(
          d.guardians,
          d.guardian_threshold,
          intent.replace_intent(
            d.vault_id,
            index,
            new_root,
            new_seed,
            new_height,
          ),
          sigs,
        )
        and {
          key_ok(new_root, new_seed, new_height),
          pays_continuing(
            continuing,
            VaultDatum {
              ..d,
              guardians: council.set_key(
                approved,
                index,
                new_root,
                new_seed,
                new_height,
              ),
            },
            own_amount,
            own_lovelace,
          ),
        }
      }
    }
  }

  else(_) {
    fail
  }
}

fn vested_now(d: VaultDatum, now: Int) -> Int {
  vesting.vested_at(d.total, d.tranche, d.start_ms, d.period_ms, d.mode, now)
}

fn key_ok(root: ByteArray, seed: ByteArray, height: Int) -> Bool {
  and {
    height >= 1,
    height <= 16,
    bytearray.length(root) == 32,
    bytearray.length(seed) == 32,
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
  min_amount: Int,
  own_lovelace: Int,
) -> Bool {
  when continuing is {
    [out] -> and {
        datum_of(out) == expected,
        money.amount_of(out.value, expected.asset_policy, expected.asset_name) >= min_amount,
        money.reserve_kept(expected.asset_policy, out.value, own_lovelace),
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
    let (valid, _) = list.foldl(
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

fn paid_to(self: Transaction, dest: VerificationKeyHash, d: VaultDatum) -> Int {
  list.foldl(
    self.outputs,
    0,
    fn(o, acc) {
      when o.address.payment_credential is {
        VerificationKey(h) ->
          if h == dest {
            acc + money.amount_of(o.value, d.asset_policy, d.asset_name)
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

const stake_hash = #"5555555555555555555555555555555555555555555555555555555555"

const receipt_policy =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const beneficiary = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const period_ms = 10_000

const start_ms = 1_000

fn council3() -> List<Guardian> {
  [
    Guardian { root: v.g0_root, seed: v.g0_seed, height: 4, next_leaf: 0 },
    Guardian { root: v.g1_root, seed: v.g1_seed, height: 4, next_leaf: 0 },
    Guardian { root: v.g2_root, seed: v.g2_seed, height: 4, next_leaf: 0 },
  ]
}

fn base_datum() -> VaultDatum {
  VaultDatum {
    receipt_policy,
    vault_id: v.vault_id,
    asset_policy: #"",
    asset_name: #"",
    total: 360 * ada,
    released: 0,
    tranche: 100 * ada,
    start_ms,
    period_ms,
    mode: 0,
    guardians: council3(),
    guardian_threshold: 2,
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

/// Vault address = vault script payment + per-vault staking script (auto-stake).
fn vault_address() -> address.Address {
  address.from_script(vault_hash) |> address.with_delegation_script(stake_hash)
}

fn vault_out(d: VaultDatum, lovelace: Int) -> Output {
  Output {
    address: vault_address(),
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
      value: assets.add(
        assets.from_lovelace(2 * ada),
        receipt_policy,
        v.vault_id,
        1,
      ),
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

fn tx_at(inputs: List<Input>, outputs: List<Output>) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs,
    outputs,
    validity_range: interval.after(now_p2),
  }
}

// ---- claims ---------------------------------------------------------------

test claim_with_privacy_attestations_succeeds() {
  let d = base_datum()
  let tx = tx_at(
    [vault_input(d), receipt_input()],
    [
      vault_out(VaultDatum { ..d, released: 300 * ada }, 62 * ada),
      pay(beneficiary, 300 * ada),
    ],
  )
  vault.spend(
    Some(d),
    Claim { attestations: two_attestations() },
    own_ref(),
    tx,
  )
}

test claim_without_receipt_nft_fails() fail {
  let d = base_datum()
  let tx = tx_at(
    [vault_input(d)],
    [vault_out(VaultDatum { ..d, released: 300 * ada }, 62 * ada)],
  )
  vault.spend(
    Some(d),
    Claim { attestations: two_attestations() },
    own_ref(),
    tx,
  )
}

test claim_with_too_few_attestations_fails() fail {
  let d = base_datum()
  let tx = tx_at(
    [vault_input(d), receipt_input()],
    [vault_out(VaultDatum { ..d, released: 300 * ada }, 62 * ada)],
  )
  vault.spend(
    Some(d),
    Claim {
      attestations: [Attestation { index: 0, signature: v.attest_sig_0 }],
    },
    own_ref(),
    tx,
  )
}

test claim_duplicate_attestation_fails() fail {
  let d = base_datum()
  let tx = tx_at(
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
  let tx = tx_at(
    [vault_input(d), receipt_input()],
    [vault_out(VaultDatum { ..d, released: 300 * ada }, 2 * ada)],
  )
  vault.spend(
    Some(d),
    Claim { attestations: two_attestations() },
    own_ref(),
    tx,
  )
}

test claim_cannot_rewrite_schedule_fails() fail {
  let d = base_datum()
  let tx = tx_at(
    [vault_input(d), receipt_input()],
    [vault_out(VaultDatum { ..d, released: 100 * ada }, 62 * ada)],
  )
  vault.spend(
    Some(d),
    Claim { attestations: two_attestations() },
    own_ref(),
    tx,
  )
}

test claim_cannot_move_staking_rewards_elsewhere_fails() fail {
  // Same datum and value, but the continuing output drops the vault's own
  // staking credential (e.g. to the attacker's): not the vault's address.
  let d = base_datum()
  let moved = Output {
    ..vault_out(VaultDatum { ..d, released: 300 * ada }, 62 * ada),
    address: address.from_script(vault_hash)
      |> address.with_delegation_key(beneficiary),
  }
  let tx = tx_at([vault_input(d), receipt_input()], [moved])
  vault.spend(
    Some(d),
    Claim { attestations: two_attestations() },
    own_ref(),
    tx,
  )
}

test claim_two_vaults_one_output_fails() fail {
  let d = base_datum()
  let second = Input {
    output_reference: OutputReference { ..own_ref(), output_index: 7 },
    output: vault_out(d, 362 * ada),
  }
  let tx = tx_at(
    [vault_input(d), second, receipt_input()],
    [vault_out(VaultDatum { ..d, released: 300 * ada }, 62 * ada)],
  )
  vault.spend(
    Some(d),
    Claim { attestations: two_attestations() },
    own_ref(),
    tx,
  )
}

test claim_final_tranche_closes_vault() {
  let d = VaultDatum { ..base_datum(), threshold: 0, released: 300 * ada }
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [vault_input(d), receipt_input()],
    outputs: [pay(beneficiary, 62 * ada)],
    validity_range: interval.after(start_ms + 3 * period_ms),
  }
  vault.spend(Some(d), Claim { attestations: [] }, own_ref(), tx)
}

// ---- top-ups: donors, drip pool, compounded staking rewards ---------------

test topup_extends_schedule() {
  let d = base_datum()
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [vault_input(d)],
    outputs: [vault_out(VaultDatum { ..d, total: 410 * ada }, 412 * ada)],
  }
  vault.spend(Some(d), TopUp, own_ref(), tx)
}

test topup_cannot_change_council_fails() fail {
  let d = base_datum()
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [vault_input(d)],
    outputs: [
      vault_out(
        VaultDatum { ..d, total: 410 * ada, guardian_threshold: 1 },
        412 * ada,
      ),
    ],
  }
  vault.spend(Some(d), TopUp, own_ref(), tx)
}

// ---- guardian council (2-of-3, quantum-safe) ------------------------------

fn sig_g0() -> GuardianSig {
  GuardianSig {
    index: 0,
    sig: PqSignature {
      leaf: 0,
      wots: v.cancel_g0_wots,
      auth_path: v.cancel_g0_path,
    },
  }
}

fn sig_g2() -> GuardianSig {
  GuardianSig {
    index: 2,
    sig: PqSignature {
      leaf: 0,
      wots: v.cancel_g2_wots,
      auth_path: v.cancel_g2_path,
    },
  }
}

fn advanced(indexes: List<Int>) -> List<Guardian> {
  list.indexed_map(
    council3(),
    fn(i, g) {
      if list.has(indexes, i) {
        Guardian { ..g, next_leaf: 1 }
      } else {
        g
      }
    },
  )
}

fn cancel_tx(d: VaultDatum, cont: VaultDatum, dest: ByteArray) -> Transaction {
  tx_at([vault_input(d)], [vault_out(cont, 302 * ada), pay(dest, 60 * ada)])
}

test council_2_of_3_quantum_safe_cancel_succeeds() {
  let d = base_datum()
  let cont = VaultDatum { ..d, total: 300 * ada, guardians: advanced([0, 2]) }
  vault.spend(
    Some(d),
    GuardianCancel { dest: v.cancel_dest, sigs: [sig_g0(), sig_g2()] },
    own_ref(),
    cancel_tx(d, cont, v.cancel_dest),
  )
}

test council_one_signature_is_not_enough_fails() fail {
  let d = base_datum()
  let cont = VaultDatum { ..d, total: 300 * ada, guardians: advanced([0]) }
  vault.spend(
    Some(d),
    GuardianCancel { dest: v.cancel_dest, sigs: [sig_g0()] },
    own_ref(),
    cancel_tx(d, cont, v.cancel_dest),
  )
}

test council_same_guardian_twice_fails() fail {
  let d = base_datum()
  let cont = VaultDatum { ..d, total: 300 * ada, guardians: advanced([0]) }
  vault.spend(
    Some(d),
    GuardianCancel { dest: v.cancel_dest, sigs: [sig_g0(), sig_g0()] },
    own_ref(),
    cancel_tx(d, cont, v.cancel_dest),
  )
}

test council_cancel_redirected_to_thief_fails() fail {
  let d = base_datum()
  let thief = #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
  let cont = VaultDatum { ..d, total: 300 * ada, guardians: advanced([0, 2]) }
  vault.spend(
    Some(d),
    GuardianCancel { dest: thief, sigs: [sig_g0(), sig_g2()] },
    own_ref(),
    cancel_tx(d, cont, thief),
  )
}

test council_cancel_must_advance_leaves_fails() fail {
  let d = base_datum()
  let cont = VaultDatum { ..d, total: 300 * ada }
  vault.spend(
    Some(d),
    GuardianCancel { dest: v.cancel_dest, sigs: [sig_g0(), sig_g2()] },
    own_ref(),
    cancel_tx(d, cont, v.cancel_dest),
  )
}

test irrevocable_vault_cannot_be_cancelled_fails() fail {
  let d = VaultDatum { ..base_datum(), guardians: [], guardian_threshold: 0 }
  let cont = VaultDatum { ..d, total: 300 * ada }
  vault.spend(
    Some(d),
    GuardianCancel { dest: v.cancel_dest, sigs: [sig_g0(), sig_g2()] },
    own_ref(),
    cancel_tx(d, cont, v.cancel_dest),
  )
}

test guardian_rotates_own_key_succeeds() {
  let d = base_datum()
  let cont = VaultDatum {
    ..d,
    guardians: council.set_key(council3(), 1, v.new_root, v.new_seed, 8),
  }
  vault.spend(
    Some(d),
    GuardianRotate {
      index: 1,
      new_root: v.new_root,
      new_seed: v.new_seed,
      new_height: 8,
      sig: PqSignature {
        leaf: 0,
        wots: v.rotate_g1_wots,
        auth_path: v.rotate_g1_path,
      },
    },
    own_ref(),
    Transaction {
      ..transaction.placeholder,
      inputs: [vault_input(d)],
      outputs: [vault_out(cont, 362 * ada)],
    },
  )
}

test guardian_cannot_rotate_someone_else_fails() fail {
  // Guardian 1's signature presented as a rotation of guardian 0.
  let d = base_datum()
  let cont = VaultDatum {
    ..d,
    guardians: council.set_key(council3(), 0, v.new_root, v.new_seed, 8),
  }
  vault.spend(
    Some(d),
    GuardianRotate {
      index: 0,
      new_root: v.new_root,
      new_seed: v.new_seed,
      new_height: 8,
      sig: PqSignature {
        leaf: 0,
        wots: v.rotate_g1_wots,
        auth_path: v.rotate_g1_path,
      },
    },
    own_ref(),
    Transaction {
      ..transaction.placeholder,
      inputs: [vault_input(d)],
      outputs: [vault_out(cont, 362 * ada)],
    },
  )
}

fn replace_sigs() -> List<GuardianSig> {
  [
    GuardianSig {
      index: 1,
      sig: PqSignature {
        leaf: 1,
        wots: v.replace_g1_wots,
        auth_path: v.replace_g1_path,
      },
    },
    GuardianSig {
      index: 2,
      sig: PqSignature {
        leaf: 1,
        wots: v.replace_g2_wots,
        auth_path: v.replace_g2_path,
      },
    },
  ]
}

test social_recovery_replaces_lost_key_succeeds() {
  // Grandma (guardian 0) lost her words; guardians 1 and 2 (at leaf 1)
  // install a fresh key for her.
  let d = VaultDatum { ..base_datum(), guardians: advanced([1, 2]) }
  let after = list.indexed_map(
    advanced([1, 2]),
    fn(i, g) {
      if i == 0 {
        Guardian { root: v.new_root, seed: v.new_seed, height: 8, next_leaf: 0 }
      } else {
        Guardian { ..g, next_leaf: 2 }
      }
    },
  )
  vault.spend(
    Some(d),
    GuardianReplace {
      index: 0,
      new_root: v.new_root,
      new_seed: v.new_seed,
      new_height: 8,
      sigs: replace_sigs(),
    },
    own_ref(),
    Transaction {
      ..transaction.placeholder,
      inputs: [vault_input(d)],
      outputs: [vault_out(VaultDatum { ..d, guardians: after }, 362 * ada)],
    },
  )
}

test social_recovery_cannot_swap_in_a_different_key_fails() fail {
  // Valid council signatures for key A, but the output installs key B.
  let d = VaultDatum { ..base_datum(), guardians: advanced([1, 2]) }
  let after = list.indexed_map(
    advanced([1, 2]),
    fn(i, g) {
      if i == 0 {
        Guardian { root: v.g1_root, seed: v.new_seed, height: 8, next_leaf: 0 }
      } else {
        Guardian { ..g, next_leaf: 2 }
      }
    },
  )
  vault.spend(
    Some(d),
    GuardianReplace {
      index: 0,
      new_root: v.g1_root,
      new_seed: v.new_seed,
      new_height: 8,
      sigs: replace_sigs(),
    },
    own_ref(),
    Transaction {
      ..transaction.placeholder,
      inputs: [vault_input(d)],
      outputs: [vault_out(VaultDatum { ..d, guardians: after }, 362 * ada)],
    },
  )
}

// ---- dollar vaults: the same vault holding a USD stablecoin ---------------
// Mainnet USDM reference (on Preprod the app mints its own test dollar).

const usd_policy = #"c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad"

const usd_name = #"0014df105553444d"

/// 1 USD = 1_000_000 units (6 decimals).
const usd = 1_000_000

fn usd_datum() -> VaultDatum {
  VaultDatum {
    ..base_datum(),
    asset_policy: usd_policy,
    asset_name: usd_name,
    total: 360 * usd,
    tranche: 100 * usd,
  }
}

fn usd_value(dollars: Int, lovelace: Int) -> assets.Assets {
  assets.from_lovelace(lovelace) |> assets.add(usd_policy, usd_name, dollars)
}

fn usd_vault_out(d: VaultDatum, dollars: Int, lovelace: Int) -> Output {
  Output { ..vault_out(d, lovelace), value: usd_value(dollars, lovelace) }
}

fn usd_vault_input(d: VaultDatum) -> Input {
  Input {
    output_reference: own_ref(),
    output: usd_vault_out(d, 360 * usd, 2 * ada),
  }
}

fn pay_usd(pkh: ByteArray, dollars: Int) -> Output {
  Output { ..pay(pkh, 2 * ada), value: usd_value(dollars, 2 * ada) }
}

test usd_claim_pays_dollars_succeeds() {
  let d = usd_datum()
  let tx = tx_at(
    [usd_vault_input(d), receipt_input()],
    [
      usd_vault_out(VaultDatum { ..d, released: 300 * usd }, 60 * usd, 2 * ada),
      pay_usd(beneficiary, 300 * usd),
    ],
  )
  vault.spend(
    Some(d),
    Claim { attestations: two_attestations() },
    own_ref(),
    tx,
  )
}

test usd_claim_cannot_drain_ada_reserve_fails() fail {
  // Right dollar amount stays, but the min-ADA reserve is skimmed.
  let d = usd_datum()
  let tx = tx_at(
    [usd_vault_input(d), receipt_input()],
    [usd_vault_out(VaultDatum { ..d, released: 300 * usd }, 60 * usd, 1 * ada)],
  )
  vault.spend(
    Some(d),
    Claim { attestations: two_attestations() },
    own_ref(),
    tx,
  )
}

test usd_claim_cannot_take_extra_dollars_fails() fail {
  let d = usd_datum()
  let tx = tx_at(
    [usd_vault_input(d), receipt_input()],
    [usd_vault_out(VaultDatum { ..d, released: 300 * usd }, 59 * usd, 2 * ada)],
  )
  vault.spend(
    Some(d),
    Claim { attestations: two_attestations() },
    own_ref(),
    tx,
  )
}

test usd_vault_ignores_fake_dollars_fails() fail {
  // A look-alike token from another policy does not count as dollars.
  let d = usd_datum()
  let fake = Output {
    ..vault_out(VaultDatum { ..d, released: 300 * usd }, 2 * ada),
    value: assets.from_lovelace(2 * ada)
      |> assets.add(
          #"deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
          usd_name,
          60 * usd,
        ),
  }
  let tx = tx_at([usd_vault_input(d), receipt_input()], [fake])
  vault.spend(
    Some(d),
    Claim { attestations: two_attestations() },
    own_ref(),
    tx,
  )
}

test usd_topup_adds_dollars_succeeds() {
  let d = usd_datum()
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [usd_vault_input(d)],
    outputs: [
      usd_vault_out(VaultDatum { ..d, total: 410 * usd }, 410 * usd, 2 * ada),
    ],
  }
  vault.spend(Some(d), TopUp, own_ref(), tx)
}

test usd_topup_with_only_ada_fails() fail {
  // Adding 50 ADA does not add 50 dollars.
  let d = usd_datum()
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [usd_vault_input(d)],
    outputs: [
      usd_vault_out(VaultDatum { ..d, total: 410 * usd }, 360 * usd, 52 * ada),
    ],
  }
  vault.spend(Some(d), TopUp, own_ref(), tx)
}

test usd_council_cancel_returns_dollars_succeeds() {
  // The same quantum-safe council signatures work for a dollar vault:
  // the unvested 60 dollars go home, the vested 300 stay for the student.
  let d = usd_datum()
  let cont = VaultDatum { ..d, total: 300 * usd, guardians: advanced([0, 2]) }
  vault.spend(
    Some(d),
    GuardianCancel { dest: v.cancel_dest, sigs: [sig_g0(), sig_g2()] },
    own_ref(),
    tx_at(
      [usd_vault_input(d)],
      [
        usd_vault_out(cont, 300 * usd, 2 * ada),
        pay_usd(v.cancel_dest, 60 * usd),
      ],
    ),
  )
}

// ---- regression: closing cancel must verify the council too -------------

fn closing_datum() -> VaultDatum {
  // Everything vested so far is already claimed: a cancel would close the
  // vault and send ALL the unvested money to `dest`.
  VaultDatum { ..base_datum(), released: 300 * ada }
}

test closing_cancel_with_council_succeeds() {
  let d = closing_datum()
  vault.spend(
    Some(d),
    GuardianCancel { dest: v.cancel_dest, sigs: [sig_g0(), sig_g2()] },
    own_ref(),
    tx_at([vault_input(d)], [pay(v.cancel_dest, 362 * ada)]),
  )
}

test closing_cancel_without_signatures_fails() fail {
  // Before the fix this PASSED: anyone could empty a vault whose student
  // was up to date with claims.
  let d = closing_datum()
  vault.spend(
    Some(d),
    GuardianCancel { dest: beneficiary, sigs: [] },
    own_ref(),
    tx_at([vault_input(d)], [pay(beneficiary, 362 * ada)]),
  )
}

test closing_cancel_with_signatures_for_other_dest_fails() fail {
  let d = closing_datum()
  vault.spend(
    Some(d),
    GuardianCancel { dest: beneficiary, sigs: [sig_g0(), sig_g2()] },
    own_ref(),
    tx_at([vault_input(d)], [pay(beneficiary, 362 * ada)]),
  )
}
