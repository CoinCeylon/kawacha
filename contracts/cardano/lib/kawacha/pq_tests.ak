//// Cross-implementation tests: TypeScript-signed, Aiken-verified.
//// The reported cpu/mem budgets are the real on-chain cost of a
//// post-quantum signature check (protocol max per tx: 10e9 cpu, 14e6 mem).

use kawacha/intent
use kawacha/vectors as v
use kawacha/xmss.{PqSignature}

test pq_guardian0_cancel_verifies() {
  xmss.verify(
    v.g0_root,
    v.g0_seed,
    4,
    0,
    intent.cancel_intent(v.vault_id, v.cancel_dest),
    PqSignature { leaf: 0, wots: v.cancel_g0_wots, auth_path: v.cancel_g0_path },
  )
}

test pq_guardian1_rotate_verifies() {
  xmss.verify(
    v.g1_root,
    v.g1_seed,
    4,
    0,
    intent.rotate_intent(v.vault_id, 1, v.new_root, v.new_seed, 8),
    PqSignature { leaf: 0, wots: v.rotate_g1_wots, auth_path: v.rotate_g1_path },
  )
}

test pq_production_height_8_verifies() {
  xmss.verify(
    v.big_root,
    v.big_seed,
    8,
    v.big_leaf,
    intent.cancel_intent(v.vault_id, v.cancel_dest),
    PqSignature {
      leaf: v.big_leaf,
      wots: v.big_cancel_wots,
      auth_path: v.big_cancel_path,
    },
  )
}

test pq_rejects_redirected_funds() {
  !xmss.verify(
    v.g0_root,
    v.g0_seed,
    4,
    0,
    intent.cancel_intent(
      v.vault_id,
      #"22222222222222222222222222222222222222222222222222222222",
    ),
    PqSignature { leaf: 0, wots: v.cancel_g0_wots, auth_path: v.cancel_g0_path },
  )
}

test pq_rejects_leaf_reuse() {
  !xmss.verify(
    v.g0_root,
    v.g0_seed,
    4,
    1,
    intent.cancel_intent(v.vault_id, v.cancel_dest),
    PqSignature { leaf: 0, wots: v.cancel_g0_wots, auth_path: v.cancel_g0_path },
  )
}

test pq_rejects_another_guardians_key() {
  !xmss.verify(
    v.g1_root,
    v.g1_seed,
    4,
    0,
    intent.cancel_intent(v.vault_id, v.cancel_dest),
    PqSignature { leaf: 0, wots: v.cancel_g0_wots, auth_path: v.cancel_g0_path },
  )
}
