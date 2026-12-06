//// Fair draw — RANDAO commit-reveal beacon on Cardano, for scholarship
//// lotteries when there are more eligible students than places.
////
//// Adapted from our L1's RANDAO beacon:
////   commit_i = blake2b(reveal_i || member_i)                (Commit)
////   reveal checked against the commitment                   (Reveal)
////   master   = blake2b(XOR(reveals) || draw_id)              (Finalize)
//// Off-chain, winners are ranked by blake2b(blake2b(master || "select") || id)
//// — anyone can recompute it (the app's "Check the draw yourself" panel).
////
//// Unpredictable if ONE member is honest. A member who commits and then
//// hides their reveal (to bias the result) FORFEITS their bond to the
//// scholarship fund — our L1's missed-reveal slash, as a Cardano rule.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash, blake2b_256}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Address, VerificationKey}
use cardano/assets
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}

pub type DrawDatum {
  draw_id: ByteArray,
  members: List<VerificationKeyHash>,
  /// #"" = not committed yet
  commits: List<ByteArray>,
  /// #"" = not revealed yet
  reveals: List<ByteArray>,
  bond: Int,
  commit_deadline: Int,
  reveal_deadline: Int,
  /// where forfeited bonds go (the scholarship fund)
  fund: Address,
  /// #"" until finalized
  master: ByteArray,
}

pub type DrawAction {
  Commit { index: Int, commitment: ByteArray }
  Reveal { index: Int, secret: ByteArray }
  Finalize
}

validator draw {
  spend(
    datum: Option<DrawDatum>,
    action: DrawAction,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(d) = datum
    expect Some(own) = list.find(
      self.inputs,
      fn(i) { i.output_reference == own_ref },
    )
    let own_address = own.output.address
    let own_lovelace = assets.lovelace_of(own.output.value)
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
    expect d.master == #""

    when action is {
      Commit { index, commitment } -> {
        expect Some(member) = list.at(d.members, index)
        expect Some(existing) = list.at(d.commits, index)
        and {
          list.has(self.extra_signatories, member),
          upper_bound(self) <= d.commit_deadline,
          existing == #"",
          bytearray.length(commitment) == 32,
          continues(
            continuing,
            DrawDatum { ..d, commits: set_at(d.commits, index, commitment) },
            own_lovelace + d.bond,
          ),
        }
      }

      Reveal { index, secret } -> {
        expect Some(member) = list.at(d.members, index)
        expect Some(c) = list.at(d.commits, index)
        expect Some(r) = list.at(d.reveals, index)
        and {
          list.has(self.extra_signatories, member),
          lower_bound(self) > d.commit_deadline,
          upper_bound(self) <= d.reveal_deadline,
          c != #"",
          r == #"",
          bytearray.length(secret) == 32,
          blake2b_256(bytearray.concat(secret, member)) == c,
          continues(
            continuing,
            DrawDatum { ..d, reveals: set_at(d.reveals, index, secret) },
            own_lovelace,
          ),
        }
      }

      Finalize -> {
        let revealed = list.filter(d.reveals, fn(r) { r != #"" })
        let triples = list.zip(list.zip(d.members, d.commits), d.reveals)
        let forfeited = list.foldl(
          triples,
          0,
          fn(t, acc) {
            let ((_, c), r) = t
            if c != #"" && r == #"" {
              acc + d.bond
            } else {
              acc
            }
          },
        )
        let returned = d.bond * list.length(revealed)
        and {
          lower_bound(self) > d.reveal_deadline,
          revealed != [],
          // every honest member gets their bond back
          list.all(
            triples,
            fn(t) {
              let ((m, _), r) = t
              r == #"" || paid_to_key(self, m) >= d.bond
            },
          ),
          // no-show bonds go to the scholarship fund
          forfeited == 0 || paid_to_address(self, d.fund) >= forfeited,
          continues(
            continuing,
            DrawDatum { ..d, master: master_seed(revealed, d.draw_id) },
            own_lovelace - returned - forfeited,
          ),
        }
      }
    }
  }

  else(_) {
    fail
  }
}

pub fn master_seed(reveals: List<ByteArray>, draw_id: ByteArray) -> ByteArray {
  let zero = bytearray.replicate(32, 0)
  let x = list.foldl(
    reveals,
    zero,
    fn(r, acc) { bytearray.xor_bytes(acc, r, False) },
  )
  blake2b_256(bytearray.concat(x, draw_id))
}

pub fn selection_seed(master: ByteArray) -> ByteArray {
  blake2b_256(bytearray.concat(master, "select"))
}

fn set_at(xs: List<ByteArray>, index: Int, value: ByteArray) -> List<ByteArray> {
  list.indexed_map(
    xs,
    fn(i, x) {
      if i == index {
        value
      } else {
        x
      }
    },
  )
}

fn continues(
  continuing: List<Output>,
  expected: DrawDatum,
  min_lovelace: Int,
) -> Bool {
  when continuing is {
    [out] -> {
      expect InlineDatum(raw) = out.datum
      expect got: DrawDatum = raw
      got == expected && assets.lovelace_of(out.value) >= min_lovelace
    }
    _ -> False
  }
}

fn lower_bound(self: Transaction) -> Int {
  expect Finite(t) = self.validity_range.lower_bound.bound_type
  t
}

fn upper_bound(self: Transaction) -> Int {
  expect Finite(t) = self.validity_range.upper_bound.bound_type
  t
}

fn paid_to_key(self: Transaction, pkh: VerificationKeyHash) -> Int {
  list.foldl(
    self.outputs,
    0,
    fn(o, acc) {
      if o.address.payment_credential == VerificationKey(pkh) {
        acc + assets.lovelace_of(o.value)
      } else {
        acc
      }
    },
  )
}

fn paid_to_address(self: Transaction, a: Address) -> Int {
  list.foldl(
    self.outputs,
    0,
    fn(o, acc) {
      if o.address == a {
        acc + assets.lovelace_of(o.value)
      } else {
        acc
      }
    },
  )
}

// ---------------------------------------------------------------- tests

const ada = 1_000_000

const m0 = #"01010101010101010101010101010101010101010101010101010101"

const m1 = #"02020202020202020202020202020202020202020202020202020202"

const m2 = #"03030303030303030303030303030303030303030303030303030303"

const s0 = #"1111111111111111111111111111111111111111111111111111111111111111"

const s1 = #"2222222222222222222222222222222222222222222222222222222222222222"

fn fund() -> Address {
  address.from_verification_key(
    #"0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f",
  )
}

fn base() -> DrawDatum {
  DrawDatum {
    draw_id: "scholarship-2026",
    members: [m0, m1, m2],
    commits: [#"", #"", #""],
    reveals: [#"", #"", #""],
    bond: 10 * ada,
    commit_deadline: 1000,
    reveal_deadline: 2000,
    fund: fund(),
    master: #"",
  }
}

fn here() -> Address {
  address.from_script(
    #"edededededededededededededededededededededededededededed",
  )
}

fn ref0() -> OutputReference {
  OutputReference {
    transaction_id: #"0909090909090909090909090909090909090909090909090909090909090909",
    output_index: 0,
  }
}

fn at_draw(d: DrawDatum, lovelace: Int) -> Output {
  Output {
    address: here(),
    value: assets.from_lovelace(lovelace),
    datum: InlineDatum(d),
    reference_script: None,
  }
}

fn to_key(pkh: ByteArray, lovelace: Int) -> Output {
  Output {
    address: address.from_verification_key(pkh),
    value: assets.from_lovelace(lovelace),
    datum: transaction.NoDatum,
    reference_script: None,
  }
}

fn tx(
  d: DrawDatum,
  lovelace: Int,
  outs: List<Output>,
  signers,
  range,
) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [
      transaction.Input {
        output_reference: ref0(),
        output: at_draw(d, lovelace),
      },
    ],
    outputs: outs,
    extra_signatories: signers,
    validity_range: range,
  }
}

test commit_by_member_before_deadline() {
  let d = base()
  let c = blake2b_256(bytearray.concat(s0, m0))
  let after = DrawDatum { ..d, commits: [c, #"", #""] }
  draw.spend(
    Some(d),
    Commit { index: 0, commitment: c },
    ref0(),
    tx(d, 2 * ada, [at_draw(after, 12 * ada)], [m0], interval.between(0, 999)),
  )
}

test commit_by_outsider_fails() fail {
  let d = base()
  let c = blake2b_256(bytearray.concat(s0, m0))
  let after = DrawDatum { ..d, commits: [c, #"", #""] }
  draw.spend(
    Some(d),
    Commit { index: 0, commitment: c },
    ref0(),
    tx(d, 2 * ada, [at_draw(after, 12 * ada)], [m1], interval.between(0, 999)),
  )
}

fn committed() -> DrawDatum {
  DrawDatum {
    ..base(),
    commits: [
      blake2b_256(bytearray.concat(s0, m0)),
      blake2b_256(bytearray.concat(s1, m1)),
      #"3333333333333333333333333333333333333333333333333333333333333333",
    ],
  }
}

test reveal_matching_secret() {
  let d = committed()
  let after = DrawDatum { ..d, reveals: [s0, #"", #""] }
  draw.spend(
    Some(d),
    Reveal { index: 0, secret: s0 },
    ref0(),
    tx(
      d,
      32 * ada,
      [at_draw(after, 32 * ada)],
      [m0],
      interval.between(1001, 1999),
    ),
  )
}

test reveal_wrong_secret_fails() fail {
  let d = committed()
  let after = DrawDatum { ..d, reveals: [s1, #"", #""] }
  draw.spend(
    Some(d),
    Reveal { index: 0, secret: s1 },
    ref0(),
    tx(
      d,
      32 * ada,
      [at_draw(after, 32 * ada)],
      [m0],
      interval.between(1001, 1999),
    ),
  )
}

test finalize_slashes_no_show_and_sets_master() {
  // m0 and m1 revealed; m2 committed but hid its reveal -> bond forfeited.
  let d = DrawDatum { ..committed(), reveals: [s0, s1, #""] }
  let after = DrawDatum { ..d, master: master_seed([s0, s1], d.draw_id) }
  draw.spend(
    Some(d),
    Finalize,
    ref0(),
    tx(
      d,
      32 * ada,
      [
        at_draw(after, 2 * ada),
        to_key(m0, 10 * ada),
        to_key(m1, 10 * ada),
        Output {
          ..to_key(#"", 0),
          address: fund(),
          value: assets.from_lovelace(10 * ada),
        },
      ],
      [],
      interval.after(2001),
    ),
  )
}

test finalize_without_paying_fund_fails() fail {
  let d = DrawDatum { ..committed(), reveals: [s0, s1, #""] }
  let after = DrawDatum { ..d, master: master_seed([s0, s1], d.draw_id) }
  draw.spend(
    Some(d),
    Finalize,
    ref0(),
    tx(
      d,
      32 * ada,
      [at_draw(after, 12 * ada), to_key(m0, 10 * ada), to_key(m1, 10 * ada)],
      [],
      interval.after(2001),
    ),
  )
}

test finalize_cannot_fake_master_fails() fail {
  let d = DrawDatum { ..committed(), reveals: [s0, s1, #""] }
  let after = DrawDatum { ..d, master: s0 }
  draw.spend(
    Some(d),
    Finalize,
    ref0(),
    tx(
      d,
      32 * ada,
      [
        at_draw(after, 2 * ada),
        to_key(m0, 10 * ada),
        to_key(m1, 10 * ada),
        Output {
          ..to_key(#"", 0),
          address: fund(),
          value: assets.from_lovelace(10 * ada),
        },
      ],
      [],
      interval.after(2001),
    ),
  )
}

test master_seed_matches_typescript() {
  // Same value packages/core beacon.ts computes for these reveals (checked in core tests).
  master_seed([s0, s1], "scholarship-2026") == blake2b_256(
    bytearray.concat(
      #"3333333333333333333333333333333333333333333333333333333333333333",
      "scholarship-2026",
    ),
  )
}
