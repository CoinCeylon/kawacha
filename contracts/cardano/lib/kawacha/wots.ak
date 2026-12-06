//// Kawacha-WOTS verifier: a Winternitz one-time signature over BLAKE2b-256.
////
//// This is a post-quantum signature check running INSIDE a Cardano validator.
//// Plutus has no lattice (ML-DSA) builtin, but it has `blake2b_256`, and a
//// hash-based signature needs nothing else. Security reduces to BLAKE2b
//// preimage/second-preimage resistance: ~128-bit even against Grover.
////
//// Byte-for-byte spec: packages/pq/src/wots.ts (the signer). Parameters:
////   n = 32, w = 16, len1 = 64, len2 = 3, len = 67 chains.
////
////   F(x)      = H(0x00 || seed || u32(leaf) || u8(chain) || u8(step) || x)
////   digest    = H(0x03 || seed || u32(leaf) || msg)
////   leafHash  = H(0x01 || seed || u32(leaf) || pk_0 || ... || pk_66)

use aiken/builtin
use aiken/collection/list
use aiken/crypto.{blake2b_256}
use aiken/primitive/bytearray

pub const chains: Int = 67

pub const max_digit: Int = 15

fn u32(n: Int) -> ByteArray {
  bytearray.from_int_big_endian(n, 4)
}

/// Continue chain `chain_idx` from position `step` through position `last`.
/// `prefix` = 0x00 || seed || u32(leaf), computed once per signature.
fn walk(
  prefix: ByteArray,
  chain_idx: Int,
  x: ByteArray,
  step: Int,
  last: Int,
) -> ByteArray {
  if step > last {
    x
  } else {
    let next = blake2b_256(
      bytearray.concat(
        prefix,
        builtin.cons_bytearray(chain_idx, builtin.cons_bytearray(step, x)),
      ),
    )
    walk(prefix, chain_idx, next, step + 1, last)
  }
}

/// 64 base-16 digits of the digest (high nibble first) + 3 checksum digits.
pub fn digits(digest: ByteArray) -> List<Int> {
  let message = bytearray.foldr(
    digest,
    [],
    fn(byte, acc) { [byte / 16, byte % 16, ..acc] },
  )
  let csum = list.foldl(message, 0, fn(d, acc) { acc + max_digit - d })
  list.concat(message, [csum / 256 % 16, csum / 16 % 16, csum % 16])
}

pub fn message_digest(seed: ByteArray, leaf: Int, msg: ByteArray) -> ByteArray {
  blake2b_256(
    bytearray.concat(
      #"03",
      bytearray.concat(seed, bytearray.concat(u32(leaf), msg)),
    ),
  )
}

/// Recompute the Merkle leaf that `sig` commits to. The signature is valid
/// iff this equals the leaf the verifier expects (checked via the XMSS root).
pub fn recover_leaf(
  seed: ByteArray,
  leaf: Int,
  msg: ByteArray,
  sig: List<ByteArray>,
) -> ByteArray {
  expect bytearray.length(seed) == 32
  expect list.length(sig) == chains
  let prefix = bytearray.concat(#"00", bytearray.concat(seed, u32(leaf)))
  let ds = digits(message_digest(seed, leaf, msg))
  let ends = do_ends(prefix, 0, sig, ds, #"")
  blake2b_256(
    bytearray.concat(
      #"01",
      bytearray.concat(seed, bytearray.concat(u32(leaf), ends)),
    ),
  )
}

fn do_ends(
  prefix: ByteArray,
  i: Int,
  sig: List<ByteArray>,
  ds: List<Int>,
  acc: ByteArray,
) -> ByteArray {
  when (sig, ds) is {
    ([], []) -> acc
    ([s, ..rest_s], [d, ..rest_d]) -> {
      // Fixed 32-byte elements: removes any ambiguity in how the chain ends
      // concatenate into the leaf hash.
      expect bytearray.length(s) == 32
      let end = walk(prefix, i, s, d, max_digit - 1)
      do_ends(prefix, i + 1, rest_s, rest_d, bytearray.concat(acc, end))
    }
    _ -> fail @"signature / digit length mismatch"
  }
}

test digits_of_zero_digest_have_max_checksum() {
  let ds = digits(
    #"0000000000000000000000000000000000000000000000000000000000000000",
  )
  list.length(ds) == 67 && list.drop(ds, 64) == [3, 12, 0]
}
