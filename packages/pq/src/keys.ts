/**
 * Guardian key derivation: one 12/24-word recovery phrase → an unlimited
 * sequence of quantum-safe XMSS trees ("generations").
 *
 * Generation g is used until its 2^h leaves run low; the guardian then signs a
 * Rotate intent with generation g that installs generation g+1's root on-chain.
 * Same idea as HD wallets (one seed, many keys) — adapted from our team's
 * post-quantum L1 work where one seed phrase drives many Dilithium accounts.
 *
 *   master       = BIP-39 seed (64 bytes, PBKDF2-HMAC-SHA512, standard)
 *   secret(g)    = H(0x06 || "kawacha/xmss/secret" || u32(g) || master)
 *   pubSeed(g)   = H(0x05 || "kawacha/xmss/seed"   || u32(g) || master)
 *
 * The recovery phrase never touches the network. Grandma writes 12 words on
 * paper; everything else is recomputed.
 */
import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { H, u32be } from './wots.js';
import { xmssKeygen, type XmssKeyPair } from './xmss.js';

export function newRecoveryPhrase(words: 12 | 24 = 12): string {
  return generateMnemonic(wordlist, words === 12 ? 128 : 256);
}

export function isValidRecoveryPhrase(phrase: string): boolean {
  return validateMnemonic(phrase.trim().toLowerCase().replace(/\s+/g, ' '), wordlist);
}

export function masterFromPhrase(phrase: string, passphrase = ''): Uint8Array {
  const normalized = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!validateMnemonic(normalized, wordlist)) throw new Error('invalid recovery phrase');
  return mnemonicToSeedSync(normalized, passphrase);
}

export function deriveGeneration(master: Uint8Array, generation: number): { secret: Uint8Array; seed: Uint8Array } {
  const g = u32be(generation);
  const secret = H(concatBytes(new Uint8Array([0x06]), utf8ToBytes('kawacha/xmss/secret'), g, master));
  const seed = H(concatBytes(new Uint8Array([0x05]), utf8ToBytes('kawacha/xmss/seed'), g, master));
  return { secret, seed };
}

export function guardianKey(phrase: string, generation = 0, height = 8, passphrase = ''): XmssKeyPair {
  const { secret, seed } = deriveGeneration(masterFromPhrase(phrase, passphrase), generation);
  return xmssKeygen(secret, seed, height);
}

/**
 * Vault-scoped guardian key. XMSS leaves are ONE-TIME keys; each vault keeps
 * its own leaf counter on-chain. If one phrase guarded two vaults with the
 * same tree, leaf 0 could end up signing two different intents (one per
 * vault) — WOTS key reuse, which enables forgeries. So every vault gets its
 * own tree, derived from the phrase AND the vault id:
 *
 *   master_v = H(0x09 || "kawacha/xmss/vault" || vault_id || master)
 *
 * The same 12 words still recover every vault; the trees never overlap.
 */
export function vaultMaster(master: Uint8Array, vaultId: string | Uint8Array): Uint8Array {
  const id = typeof vaultId === 'string' ? hexToBytes(vaultId) : vaultId;
  if (id.length !== 32) throw new Error('vault id must be 32 bytes');
  return H(concatBytes(new Uint8Array([0x09]), utf8ToBytes('kawacha/xmss/vault'), id, master));
}

export function vaultGuardianKey(phrase: string, vaultId: string | Uint8Array, generation = 0, height = 8, passphrase = ''): XmssKeyPair {
  const { secret, seed } = deriveGeneration(vaultMaster(masterFromPhrase(phrase, passphrase), vaultId), generation);
  return xmssKeygen(secret, seed, height);
}

export { wordlist };
