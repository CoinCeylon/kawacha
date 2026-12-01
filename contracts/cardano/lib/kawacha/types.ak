//// Shared on-chain types for the Kawacha vault and receipt policy.

use aiken/crypto.{Signature, VerificationKey, VerificationKeyHash}
use cardano/assets.{PolicyId}
use kawacha/xmss.{PqSignature}

/// One vault = one UTxO at the vault script, plus one receipt NFT held by
/// the beneficiary. Holding the NFT is the right to claim — and it can be
/// handed over (e.g. a parent holds it until the child turns 18).
pub type VaultDatum {
  /// Policy of the receipt NFT (the one-shot receipt minting policy).
  receipt_policy: PolicyId,
  /// Asset name of the receipt NFT; also the vault's public id (32 bytes).
  vault_id: ByteArray,
  // --- schedule (lovelace / POSIX ms) -------------------------------------
  total: Int,
  released: Int,
  tranche: Int,
  start_ms: Int,
  period_ms: Int,
  /// 0 = stepped monthly tranches, 1 = continuous stream
  mode: Int,
  // --- guardian: quantum-safe XMSS key, state held on-chain ---------------
  /// pq_height = 0 makes the vault IRREVOCABLE (no guardian at all).
  pq_root: ByteArray,
  pq_seed: ByteArray,
  pq_height: Int,
  pq_next_leaf: Int,
  // --- privacy gate: Midnight eligibility, carried by k-of-n attesters ----
  attesters: List<VerificationKey>,
  /// 0 = no eligibility gate
  threshold: Int,
  /// Opaque Midnight binding tag (computed off-chain with compact-runtime);
  /// attesters only vouch for proofs made against THIS tag.
  beneficiary_tag: ByteArray,
}

pub type Attestation {
  index: Int,
  signature: Signature,
}

pub type VaultAction {
  /// Beneficiary (receipt holder) withdraws everything vested so far.
  Claim { attestations: List<Attestation> }
  /// Anyone adds funds; the schedule extends at the same tranche size.
  TopUp
  /// Guardian reclaims UNVESTED funds to `dest` (quantum-safe signature).
  GuardianCancel { dest: VerificationKeyHash, sig: PqSignature }
  /// Guardian moves control to a fresh XMSS tree (key rotation / exhaustion).
  GuardianRotate {
    new_root: ByteArray,
    new_seed: ByteArray,
    new_height: Int,
    sig: PqSignature,
  }
}

pub type ReceiptAction {
  MintReceipt
  BurnReceipt
}
