//// Cross-implementation tests: TypeScript-signed, Aiken-verified.
//// The reported cpu/mem budgets are the real on-chain cost of a
//// post-quantum signature check (protocol max per tx: 10e9 cpu, 14e6 mem).

use kawacha/intent
use kawacha/vectors as v
use kawacha/xmss.{PqSignature}

test pq_cancel_signature_verifies_h4() {
  xmss.verify(
    v.guardian_root_h4,
    v.guardian_seed,
    4,
    0,
    intent.cancel_intent(v.vault_id, v.cancel_dest),
    PqSignature { leaf: 0, wots: v.cancel_sig_wots, auth_path: v.cancel_sig_path },
  )
}

test pq_rotate_signature_verifies_h4() {
  xmss.verify(
    v.guardian_root_h4,
    v.guardian_seed,
    4,
    1,
    intent.rotate_intent(v.vault_id, v.rotate_new_root, v.rotate_new_seed, 8),
    PqSignature { leaf: 1, wots: v.rotate_sig_wots, auth_path: v.rotate_sig_path },
  )
}

test pq_production_height_8_verifies() {
  xmss.verify(
    v.guardian_root_h8,
    v.guardian_seed,
    8,
    v.cancel_h8_leaf,
    intent.cancel_intent(v.vault_id, v.cancel_dest),
    PqSignature {
      leaf: v.cancel_h8_leaf,
      wots: v.cancel_h8_wots,
      auth_path: v.cancel_h8_path,
    },
  )
}

test pq_rejects_redirected_funds() {
  // Same signature, attacker swaps the destination: must fail.
  !xmss.verify(
    v.guardian_root_h4,
    v.guardian_seed,
    4,
    0,
    intent.cancel_intent(
      v.vault_id,
      #"22222222222222222222222222222222222222222222222222222222",
    ),
    PqSignature { leaf: 0, wots: v.cancel_sig_wots, auth_path: v.cancel_sig_path },
  )
}

test pq_rejects_leaf_reuse() {
  // Valid signature for leaf 0, but the ledger says next_leaf = 1.
  !xmss.verify(
    v.guardian_root_h4,
    v.guardian_seed,
    4,
    1,
    intent.cancel_intent(v.vault_id, v.cancel_dest),
    PqSignature { leaf: 0, wots: v.cancel_sig_wots, auth_path: v.cancel_sig_path },
  )
}

test pq_rejects_wrong_root() {
  !xmss.verify(
    v.guardian_root_h8,
    v.guardian_seed,
    4,
    0,
    intent.cancel_intent(v.vault_id, v.cancel_dest),
    PqSignature { leaf: 0, wots: v.cancel_sig_wots, auth_path: v.cancel_sig_path },
  )
}
