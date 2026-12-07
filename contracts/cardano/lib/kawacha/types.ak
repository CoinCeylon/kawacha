//// Shared on-chain types for the Kawacha vault, receipt, staking and fund validators.

use aiken/crypto.{Signature, VerificationKey, VerificationKeyHash}
use cardano/assets.{PolicyId}
use kawacha/xmss.{PqSignature}

/// One member of the guardian council: a quantum-safe XMSS key whose
/// one-time-key counter lives ON-CHAIN (so a leaf can never be reused).
pub type Guardian {
  root: ByteArray,
  seed: ByteArray,
  height: Int,
  next_leaf: Int,
}

/// A guardian's signature inside a council action.
pub type GuardianSig {
  index: Int,
  sig: PqSignature,
}

/// One vault = one UTxO at the vault script, plus one receipt NFT held by
/// the beneficiary. Holding the NFT is the right to claim — and it can be
/// handed over (e.g. a parent holds it until the child turns 18).
pub type VaultDatum {
  /// Policy of the receipt NFT (the one-shot receipt minting policy).
  receipt_policy: PolicyId,
  /// Asset name of the receipt NFT; also the vault's public id (32 bytes).
  vault_id: ByteArray,
  /// What the vault holds: ADA (#"", #"") or one native token, e.g. the USDM
  /// stablecoin so the savings keep their value in dollars.
  asset_policy: ByteArray,
  asset_name: ByteArray,
  // --- schedule (in the vault's asset / POSIX ms) -------------------------
  total: Int,
  released: Int,
  tranche: Int,
  start_ms: Int,
  period_ms: Int,
  /// 0 = stepped monthly tranches, 1 = continuous stream
  mode: Int,
  // --- guardian council: m-of-n quantum-safe keys (social recovery) -------
  /// [] (or threshold 0) makes the vault IRREVOCABLE.
  guardians: List<Guardian>,
  guardian_threshold: Int,
  // --- privacy gate: Midnight eligibility, carried by k-of-n attesters ----
  attesters: List<VerificationKey>,
  /// 0 = no eligibility gate
  threshold: Int,
  /// Midnight binding tag H(holder, vault_id); attesters only vouch for
  /// rotating monthly pseudonyms proven against THIS tag.
  beneficiary_tag: ByteArray,
}

pub type Attestation {
  index: Int,
  signature: Signature,
}

pub type VaultAction {
  /// Beneficiary (receipt holder) withdraws everything vested so far.
  Claim { attestations: List<Attestation> }
  /// Anyone adds funds (donors, the drip pool, compounded staking rewards);
  /// the schedule extends at the same tranche size.
  TopUp
  /// Council (>= threshold guardians) reclaims UNVESTED funds to `dest`.
  GuardianCancel { dest: VerificationKeyHash, sigs: List<GuardianSig> }
  /// One guardian moves to a fresh key generation (key exhaustion / hygiene).
  GuardianRotate {
    index: Int,
    new_root: ByteArray,
    new_seed: ByteArray,
    new_height: Int,
    sig: PqSignature,
  }
  /// Social recovery: >= threshold guardians replace a guardian whose
  /// recovery words were lost.
  GuardianReplace {
    index: Int,
    new_root: ByteArray,
    new_seed: ByteArray,
    new_height: Int,
    sigs: List<GuardianSig>,
  }
}

pub type ReceiptAction {
  MintReceipt
  BurnReceipt
}

/// Donor drip pool: donations flow to enrolled vaults at a fixed rate per
/// period — never all at once, and never back-paid to late joiners.
pub type Member {
  vault_id: ByteArray,
  paid: Int,
  joined_ms: Int,
}

pub type FundDatum {
  manager: VerificationKeyHash,
  vault_hash: ByteArray,
  /// The pool's asset — must match the asset of every vault it feeds.
  asset_policy: ByteArray,
  asset_name: ByteArray,
  per_period: Int,
  period_ms: Int,
  members: List<Member>,
}

pub type FundAction {
  Donate
  Enroll { vault_id: ByteArray }
  Remove { index: Int }
  Drip { index: Int }
  Close
}
