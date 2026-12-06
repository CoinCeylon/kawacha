//// Guardian council: m-of-n QUANTUM-SAFE multi-signature with on-chain
//// one-time-key state per guardian, plus social recovery.
////
//// Our L1 used a 6-of-9 genesis council with veto power. A family vault uses
//// the same idea at human scale: grandma + two trusted people, any 2 of 3.
//// If grandma loses her 12 words, the other two can install a new key for
//// her — the funds are never stuck, and no single person can act alone.
////
//// Every signature is an XMSS signature verified on-chain; every signer's
//// leaf counter is advanced in the continuing datum.

use aiken/collection/list
use kawacha/types.{Guardian, GuardianSig}
use kawacha/xmss

/// Maximum guardians and threshold — bounded so the worst case (3 XMSS
/// verifications) stays inside a transaction's execution budget.
pub const max_guardians: Int = 5

pub const max_threshold: Int = 3

/// Verify >= threshold distinct guardian signatures over `msg` (strictly
/// increasing indexes). Returns the guardian list with every signer's
/// next_leaf advanced by one. Fails on any invalid signature.
pub fn approve(
  guardians: List<Guardian>,
  threshold: Int,
  msg: ByteArray,
  sigs: List<GuardianSig>,
) -> List<Guardian> {
  expect threshold >= 1
  expect list.length(sigs) >= threshold
  let (_, used) = list.foldl(
    sigs,
    (-1, []),
    fn(s, acc) {
      let (last, used) = acc
      expect s.index > last
      expect Some(g) = list.at(guardians, s.index)
      expect xmss.verify(g.root, g.seed, g.height, g.next_leaf, msg, s.sig)
      (s.index, [s.index, ..used])
    },
  )
  list.indexed_map(
    guardians,
    fn(i, g) {
      if list.has(used, i) {
        Guardian { ..g, next_leaf: g.next_leaf + 1 }
      } else {
        g
      }
    },
  )
}

pub fn set_key(
  guardians: List<Guardian>,
  index: Int,
  root: ByteArray,
  seed: ByteArray,
  height: Int,
) -> List<Guardian> {
  list.indexed_map(
    guardians,
    fn(i, g) {
      if i == index {
        Guardian { root, seed, height, next_leaf: 0 }
      } else {
        g
      }
    },
  )
}
