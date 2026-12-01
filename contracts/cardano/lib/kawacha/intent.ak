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

pub fn rotate_intent(
  vault_id: ByteArray,
  new_root: ByteArray,
  new_seed: ByteArray,
  new_height: Int,
) -> ByteArray {
  bytearray.concat(
    magic,
    bytearray.concat(
      vault_id,
      bytearray.concat(
        #"02",
        bytearray.concat(
          new_root,
          bytearray.concat(new_seed, bytearray.from_int_big_endian(new_height, 1)),
        ),
      ),
    ),
  )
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
