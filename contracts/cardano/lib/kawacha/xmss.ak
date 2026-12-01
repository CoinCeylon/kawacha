//// Kawacha-XMSS: many quantum-safe signatures under one 32-byte root.
////
//// The vault datum stores (root, seed, height, next_leaf). The validator only
//// accepts a signature at leaf == next_leaf and writes next_leaf + 1 into the
//// continuing datum, so THE LEDGER IS THE STATE COUNTER: a one-time key can
//// never be used twice — the classic failure mode of stateful hash-based
//// signatures (NIST SP 800-208, RFC 8391 §4).

use aiken/collection/list
use aiken/crypto.{blake2b_256}
use aiken/primitive/bytearray
use kawacha/wots

pub type PqSignature {
  leaf: Int,
  wots: List<ByteArray>,
  auth_path: List<ByteArray>,
}

pub fn node_hash(left: ByteArray, right: ByteArray) -> ByteArray {
  blake2b_256(bytearray.concat(#"02", bytearray.concat(left, right)))
}

/// Fold an authentication path (siblings bottom-up) from a leaf to the root.
pub fn root_from_path(
  leaf_value: ByteArray,
  index: Int,
  path: List<ByteArray>,
) -> ByteArray {
  when path is {
    [] -> leaf_value
    [sibling, ..rest] -> {
      let parent =
        if index % 2 == 0 {
          node_hash(leaf_value, sibling)
        } else {
          node_hash(sibling, leaf_value)
        }
      root_from_path(parent, index / 2, rest)
    }
  }
}

pub fn pow2(h: Int) -> Int {
  if h <= 0 {
    1
  } else {
    2 * pow2(h - 1)
  }
}

/// Full verification against a committed root at a REQUIRED leaf index.
pub fn verify(
  root: ByteArray,
  seed: ByteArray,
  height: Int,
  expected_leaf: Int,
  msg: ByteArray,
  sig: PqSignature,
) -> Bool {
  and {
    height >= 1,
    height <= 16,
    sig.leaf == expected_leaf,
    sig.leaf >= 0,
    sig.leaf < pow2(height),
    list.length(sig.auth_path) == height,
    {
      let leaf_value = wots.recover_leaf(seed, sig.leaf, msg, sig.wots)
      root_from_path(leaf_value, sig.leaf, sig.auth_path) == root
    },
  }
}
