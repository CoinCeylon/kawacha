//// Byte-exact intents (mirror of packages/core/src/intents.ts). A signature
//// authorises exactly the action named in these bytes and nothing else.

use aiken/primitive/bytearray

pub const magic: ByteArray = "KWC1"

pub fn cancel_intent(vault_id: ByteArray, dest: ByteArray) -> ByteArray {
  bytearray.concat(
    magic,
    bytearray.concat(vault_id, bytearray.concat(#"01", dest)),
  )
}

fn key_change(
  tag: ByteArray,
  vault_id: ByteArray,
  index: Int,
  new_root: ByteArray,
  new_seed: ByteArray,
  new_height: Int,
) -> ByteArray {
  bytearray.concat(
    magic,
    bytearray.concat(
      vault_id,
      bytearray.concat(
        tag,
        bytearray.concat(
          bytearray.from_int_big_endian(index, 1),
          bytearray.concat(
            new_root,
            bytearray.concat(
              new_seed,
              bytearray.from_int_big_endian(new_height, 1),
            ),
          ),
        ),
      ),
    ),
  )
}

/// Guardian `index` rotates its own key to a new generation.
pub fn rotate_intent(
  vault_id: ByteArray,
  index: Int,
  new_root: ByteArray,
  new_seed: ByteArray,
  new_height: Int,
) -> ByteArray {
  key_change(#"02", vault_id, index, new_root, new_seed, new_height)
}

/// The council replaces guardian `index` (social recovery).
pub fn replace_intent(
  vault_id: ByteArray,
  index: Int,
  new_root: ByteArray,
  new_seed: ByteArray,
  new_height: Int,
) -> ByteArray {
  key_change(#"03", vault_id, index, new_root, new_seed, new_height)
}

pub fn eligibility_message(vault_id: ByteArray, period: Int) -> ByteArray {
  bytearray.concat(
    magic,
    bytearray.concat(
      vault_id,
      bytearray.concat(#"10", bytearray.from_int_big_endian(period, 8)),
    ),
  )
}
