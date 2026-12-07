//// Donor drip pool — "topUpRewards" from our L1, re-built for scholarships.
////
//// Donors put money into ONE shared pool. The pool streams it to every
//// enrolled student vault at a fixed rate per period:
////   * never all at once — a big donation lasts the whole programme;
////   * no back-pay — a vault enrolled in March accrues from March, so
////     nobody can join just before a donation and grab it (the same
////     anti-stake-and-run property as our L1's reward drip);
////   * anyone can "crank" a drip (the attester service does it monthly),
////     but the money can only go INTO the enrolled vault, where the vault's
////     own schedule and the Midnight eligibility gate still apply.
////
//// The pool manager (e.g. the scholarship board) can enroll / remove vaults
//// and close the pool; it can never redirect a drip.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Script}
use cardano/assets
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use kawacha/money
use kawacha/types.{
  Close, Donate, Drip, Enroll, FundAction, FundDatum, Member, Remove, VaultDatum,
}
use kawacha/vesting

/// Kept in the pool so its UTxO always satisfies the ledger's min-ADA rule.
pub const reserve: Int = 2_000_000

pub const max_members: Int = 40

validator fund {
  spend(
    datum: Option<FundDatum>,
    action: FundAction,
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
      Donate ->
        when continuing is {
          [out] -> and {
              fund_datum(out) == d,
              money.amount_of(out.value, d.asset_policy, d.asset_name) > own_amount,
              money.reserve_kept(d.asset_policy, out.value, own_lovelace),
            }
          _ -> False
        }

      Enroll { vault_id } -> {
        let now = lower_bound_ms(self)
        and {
          signed_by(self, d.manager),
          bytearray.length(vault_id) == 32,
          list.length(d.members) < max_members,
          !list.any(d.members, fn(m) { m.vault_id == vault_id }),
          continues(
            continuing,
            FundDatum {
              ..d,
              members: list.concat(
                d.members,
                [Member { vault_id, paid: 0, joined_ms: now }],
              ),
            },
            own_amount,
            own_lovelace,
          ),
        }
      }

      Remove { index } -> and {
          signed_by(self, d.manager),
          index >= 0,
          index < list.length(d.members),
          continues(
            continuing,
            FundDatum {
              ..d,
              members: list.concat(
                list.take(d.members, index),
                list.drop(d.members, index + 1),
              ),
            },
            own_amount,
            own_lovelace,
          ),
        }

      Drip { index } -> {
        expect Some(m) = list.at(d.members, index)
        let now = lower_bound_ms(self)
        let owed = entitled(d, m, now) - m.paid
        let available = if money.is_ada(d.asset_policy) {
          own_amount - reserve
        } else {
          own_amount
        }
        let amount = if owed < available {
          owed
        } else {
          available
        }
        and {
          amount > 0,
          continues(
            continuing,
            FundDatum {
              ..d,
              members: list.indexed_map(
                d.members,
                fn(i, x) {
                  if i == index {
                    Member { ..x, paid: x.paid + amount }
                  } else {
                    x
                  }
                },
              ),
            },
            own_amount - amount,
            own_lovelace,
          ),
          vault_receives(self, d, m.vault_id, amount),
        }
      }

      Close -> signed_by(self, d.manager)
    }
  }

  else(_) {
    fail
  }
}

/// Accrues one `per_period` at enrollment and one more each period after —
/// a pure function of time, like every schedule in Kawacha.
pub fn entitled(d: FundDatum, m: Member, now: Int) -> Int {
  if now < m.joined_ms {
    0
  } else {
    ( vesting.period_index(m.joined_ms, d.period_ms, now) + 1 ) * d.per_period
  }
}

/// The enrolled vault is spent and recreated holding >= `amount` more.
/// (The vault's own TopUp rule adds it to the vault's schedule total.)
fn vault_receives(
  self: Transaction,
  d: FundDatum,
  vault_id: ByteArray,
  amount: Int,
) -> Bool {
  let vault_hash = d.vault_hash
  let is_target = fn(o: Output) {
    when (o.address.payment_credential, o.datum) is {
      (Script(h), InlineDatum(raw)) ->
        if h == vault_hash {
          expect vd: VaultDatum = raw
          and {
            vd.vault_id == vault_id,
            // the pool only feeds vaults holding the same asset
            vd.asset_policy == d.asset_policy,
            vd.asset_name == d.asset_name,
          }
        } else {
          False
        }
      _ -> False
    }
  }
  when
    (
      list.filter(self.inputs, fn(i) { is_target(i.output) }),
      list.filter(self.outputs, is_target),
    )
  is {
    ([vin], [vout]) -> and {
        vout.address == vin.output.address,
        money.amount_of(vout.value, d.asset_policy, d.asset_name) >= money.amount_of(
          vin.output.value,
          d.asset_policy,
          d.asset_name,
        ) + amount,
      }
    _ -> False
  }
}

fn fund_datum(out: Output) -> FundDatum {
  expect InlineDatum(raw) = out.datum
  expect d: FundDatum = raw
  d
}

fn continues(
  continuing: List<Output>,
  expected: FundDatum,
  min_amount: Int,
  own_lovelace: Int,
) -> Bool {
  when continuing is {
    [out] -> and {
        fund_datum(out) == expected,
        money.amount_of(out.value, expected.asset_policy, expected.asset_name) >= min_amount,
        money.reserve_kept(expected.asset_policy, out.value, own_lovelace),
        out.reference_script == None,
      }
    _ -> False
  }
}

fn signed_by(self: Transaction, pkh: VerificationKeyHash) -> Bool {
  list.has(self.extra_signatories, pkh)
}

fn lower_bound_ms(self: Transaction) -> Int {
  expect Finite(t) = self.validity_range.lower_bound.bound_type
  t
}

// ---------------------------------------------------------------- tests

const ada = 1_000_000

const manager = #"0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e"

const vhash = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const va = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const vb = #"b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2"

fn pool_addr() -> address.Address {
  address.from_script(
    #"f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0",
  )
}

fn fd(members: List<Member>) -> FundDatum {
  FundDatum {
    manager,
    vault_hash: vhash,
    asset_policy: #"",
    asset_name: #"",
    per_period: 10 * ada,
    period_ms: 1000,
    members,
  }
}

fn two_members() -> List<Member> {
  [
    Member { vault_id: va, paid: 0, joined_ms: 0 },
    Member { vault_id: vb, paid: 0, joined_ms: 2500 },
  ]
}

fn pool_out(d: FundDatum, lovelace: Int) -> Output {
  Output {
    address: pool_addr(),
    value: assets.from_lovelace(lovelace),
    datum: InlineDatum(d),
    reference_script: None,
  }
}

fn pref() -> OutputReference {
  OutputReference {
    transaction_id: #"0303030303030303030303030303030303030303030303030303030303030303",
    output_index: 0,
  }
}

fn pool_in(d: FundDatum, lovelace: Int) -> transaction.Input {
  transaction.Input { output_reference: pref(), output: pool_out(d, lovelace) }
}

fn student_vault(id: ByteArray, total: Int) -> VaultDatum {
  VaultDatum {
    receipt_policy: #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    vault_id: id,
    asset_policy: #"",
    asset_name: #"",
    total,
    released: 0,
    tranche: 10 * ada,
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

fn vault_at(id: ByteArray, total: Int, lovelace: Int) -> Output {
  Output {
    address: address.from_script(vhash),
    value: assets.from_lovelace(lovelace),
    datum: InlineDatum(student_vault(id, total)),
    reference_script: None,
  }
}

fn vin(id: ByteArray) -> transaction.Input {
  transaction.Input {
    output_reference: OutputReference { ..pref(), output_index: 5 },
    output: vault_at(id, 12 * ada, 14 * ada),
  }
}

fn at(t: Int, inputs, outputs, signers) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs,
    outputs,
    extra_signatories: signers,
    validity_range: interval.after(t),
  }
}

fn paid(ms: List<Member>, index: Int, amount: Int) -> List<Member> {
  list.indexed_map(
    ms,
    fn(i, m) {
      if i == index {
        Member { ..m, paid: m.paid + amount }
      } else {
        m
      }
    },
  )
}

test donate_adds_to_the_pool() {
  let d = fd(two_members())
  fund.spend(
    Some(d),
    Donate,
    pref(),
    at(0, [pool_in(d, 100 * ada)], [pool_out(d, 600 * ada)], []),
  )
}

test manager_enrolls_a_vault() {
  let d = fd([])
  let after = fd([Member { vault_id: va, paid: 0, joined_ms: 4000 }])
  fund.spend(
    Some(d),
    Enroll { vault_id: va },
    pref(),
    at(4000, [pool_in(d, 100 * ada)], [pool_out(after, 100 * ada)], [manager]),
  )
}

test stranger_cannot_enroll_fails() fail {
  let d = fd([])
  let after = fd([Member { vault_id: va, paid: 0, joined_ms: 4000 }])
  fund.spend(
    Some(d),
    Enroll { vault_id: va },
    pref(),
    at(4000, [pool_in(d, 100 * ada)], [pool_out(after, 100 * ada)], []),
  )
}

test drip_pays_three_periods_into_the_vault() {
  // Member A joined at 0; at t = 2500 three periods are owed: 30 ADA.
  let d = fd(two_members())
  fund.spend(
    Some(d),
    Drip { index: 0 },
    pref(),
    at(
      2500,
      [pool_in(d, 100 * ada), vin(va)],
      [
        pool_out(fd(paid(two_members(), 0, 30 * ada)), 70 * ada),
        vault_at(va, 42 * ada, 44 * ada),
      ],
      [],
    ),
  )
}

test drip_cannot_overpay_fails() fail {
  let d = fd(two_members())
  fund.spend(
    Some(d),
    Drip { index: 0 },
    pref(),
    at(
      2500,
      [pool_in(d, 100 * ada), vin(va)],
      [
        pool_out(fd(paid(two_members(), 0, 40 * ada)), 60 * ada),
        vault_at(va, 52 * ada, 54 * ada),
      ],
      [],
    ),
  )
}

test drip_cannot_divert_to_another_vault_fails() fail {
  let d = fd(two_members())
  fund.spend(
    Some(d),
    Drip { index: 0 },
    pref(),
    at(
      2500,
      [pool_in(d, 100 * ada), vin(vb)],
      [
        pool_out(fd(paid(two_members(), 0, 30 * ada)), 70 * ada),
        vault_at(vb, 42 * ada, 44 * ada),
      ],
      [],
    ),
  )
}

test late_joiner_gets_no_back_pay() {
  // Member B joined at 2500: at t = 2600 only ONE period is owed (10 ADA).
  let d = fd(two_members())
  fund.spend(
    Some(d),
    Drip { index: 1 },
    pref(),
    at(
      2600,
      [pool_in(d, 100 * ada), vin(vb)],
      [
        pool_out(fd(paid(two_members(), 1, 10 * ada)), 90 * ada),
        vault_at(vb, 22 * ada, 24 * ada),
      ],
      [],
    ),
  )
}

test drip_twice_in_one_period_fails() fail {
  let ms = paid(two_members(), 0, 30 * ada)
  let d = fd(ms)
  fund.spend(
    Some(d),
    Drip { index: 0 },
    pref(),
    at(
      2900,
      [pool_in(d, 70 * ada), vin(va)],
      [pool_out(d, 70 * ada), vault_at(va, 12 * ada, 14 * ada)],
      [],
    ),
  )
}

test drip_pays_what_is_left_when_pool_runs_low() {
  // 30 ADA owed, only 7 ADA above the reserve: pays 7.
  let d = fd(two_members())
  fund.spend(
    Some(d),
    Drip { index: 0 },
    pref(),
    at(
      2500,
      [pool_in(d, 9 * ada), vin(va)],
      [
        pool_out(fd(paid(two_members(), 0, 7 * ada)), 2 * ada),
        vault_at(va, 19 * ada, 21 * ada),
      ],
      [],
    ),
  )
}

// ---- dollar pool: donors give USD stablecoin, students receive dollars ----

const usd_policy = #"c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad"

const usd_name = #"0014df105553444d"

const usd = 1_000_000

fn usd_fd(members: List<Member>) -> FundDatum {
  FundDatum {
    ..fd(members),
    asset_policy: usd_policy,
    asset_name: usd_name,
    per_period: 10 * usd,
  }
}

fn with_usd(o: Output, dollars: Int) -> Output {
  Output { ..o, value: assets.add(o.value, usd_policy, usd_name, dollars) }
}

fn usd_vault(id: ByteArray, total: Int) -> VaultDatum {
  VaultDatum {
    ..student_vault(id, total),
    asset_policy: usd_policy,
    asset_name: usd_name,
  }
}

fn usd_vault_at(id: ByteArray, total: Int, dollars: Int) -> Output {
  with_usd(
    Output {
      ..vault_at(id, total, 2 * ada),
      datum: InlineDatum(usd_vault(id, total)),
    },
    dollars,
  )
}

test usd_pool_drips_dollars_into_a_dollar_vault() {
  let d = usd_fd(two_members())
  fund.spend(
    Some(d),
    Drip { index: 0 },
    pref(),
    at(
      2500,
      [
        transaction.Input {
          output_reference: pref(),
          output: with_usd(pool_out(d, 2 * ada), 100 * usd),
        },
        transaction.Input {
          output_reference: OutputReference { ..pref(), output_index: 5 },
          output: usd_vault_at(va, 12 * usd, 12 * usd),
        },
      ],
      [
        with_usd(
          pool_out(usd_fd(paid(two_members(), 0, 30 * usd)), 2 * ada),
          70 * usd,
        ),
        usd_vault_at(va, 42 * usd, 42 * usd),
      ],
      [],
    ),
  )
}

test usd_pool_cannot_feed_an_ada_vault_fails() fail {
  // Paying "30" into an ADA vault would mix currencies: refused.
  let d = usd_fd(two_members())
  fund.spend(
    Some(d),
    Drip { index: 0 },
    pref(),
    at(
      2500,
      [
        transaction.Input {
          output_reference: pref(),
          output: with_usd(pool_out(d, 2 * ada), 100 * usd),
        },
        vin(va),
      ],
      [
        with_usd(
          pool_out(usd_fd(paid(two_members(), 0, 30 * usd)), 2 * ada),
          70 * usd,
        ),
        with_usd(vault_at(va, 42 * ada, 14 * ada), 30 * usd),
      ],
      [],
    ),
  )
}

test usd_pool_reserve_cannot_be_skimmed_fails() fail {
  let d = usd_fd(two_members())
  fund.spend(
    Some(d),
    Donate,
    pref(),
    at(
      0,
      [
        transaction.Input {
          output_reference: pref(),
          output: with_usd(pool_out(d, 2 * ada), 100 * usd),
        },
      ],
      [with_usd(pool_out(d, 1 * ada), 150 * usd)],
      [],
    ),
  )
}
