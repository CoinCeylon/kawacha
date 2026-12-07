//// Asset-generic amounts. A vault (or the drip pool) holds either ADA
//// (asset_policy = #"") or ONE native token such as a USD stablecoin
//// (mainnet USDM: policy c48cbb3d…47ad, asset 0014df105553444d).
////
//// Token vaults keep a small ADA reserve for the ledger's min-UTxO rule;
//// every continuing output must keep at least that ADA, so nobody can drain
//// the reserve while moving tokens.

use aiken/primitive/bytearray
use cardano/assets.{Assets}

pub fn is_ada(policy: ByteArray) -> Bool {
  policy == #""
}

pub fn amount_of(v: Assets, policy: ByteArray, name: ByteArray) -> Int {
  if is_ada(policy) {
    assets.lovelace_of(v)
  } else {
    assets.quantity_of(v, policy, name)
  }
}

/// A well-formed asset reference: ADA, or a 28-byte policy with a name of
/// at most 32 bytes.
pub fn valid_asset(policy: ByteArray, name: ByteArray) -> Bool {
  if is_ada(policy) {
    name == #""
  } else {
    and {
      bytearray.length(policy) == 28,
      bytearray.length(name) <= 32,
    }
  }
}

/// The ADA reserve rule for token holders (always true for ADA holders,
/// whose amount check already covers lovelace).
pub fn reserve_kept(policy: ByteArray, out: Assets, in_lovelace: Int) -> Bool {
  is_ada(policy) || assets.lovelace_of(out) >= in_lovelace
}

test usdm_reference_is_valid() {
  valid_asset(
    #"c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad",
    #"0014df105553444d",
  ) && valid_asset(#"", #"") && !valid_asset(#"", #"00")
}

test amount_of_token_ignores_ada() {
  let v = assets.from_lovelace(2_000_000)
    |> assets.add(
        #"c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad",
        #"0014df105553444d",
        500_000_000,
      )
  amount_of(
    v,
    #"c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad",
    #"0014df105553444d",
  ) == 500_000_000 && amount_of(v, #"", #"") == 2_000_000
}
