import { useMemo, useState } from 'react';
import { wotsTrace, digits, messageDigest, signatureFromJson, fromHex, xmssVerify, signatureBytes } from '@kawacha/pq';
import type { PqProof } from '../lib/sim';
import { short } from '../lib/format';

/**
 * Shows EXACTLY what the Cardano validator computes for a quantum-safe
 * signature, then lets you re-run it in the browser — or try to forge it.
 */
export function ProofViewer({ proof }: { proof: PqProof }) {
  const sig = useMemo(() => signatureFromJson(proof.signature), [proof]);
  const seed = fromHex(proof.seed);
  const msg = fromHex(proof.intentHex);
  const trace = useMemo(() => wotsTrace(seed, sig.leaf, msg, sig.wots), [proof]);
  const totalSteps = trace.reduce((a, c) => a + c.verifierSteps, 0);
  const [result, setResult] = useState<string>('');
  const pk = { root: fromHex(proof.root), seed, height: proof.height };

  const reverify = () => {
    const t0 = performance.now();
    const ok = xmssVerify(pk, msg, sig);
    setResult(ok ? `✅ Valid — recomputed ${totalSteps + 1 + proof.height} BLAKE2b hashes in ${(performance.now() - t0).toFixed(0)} ms, root matches.` : '❌ Invalid');
  };
  const forge = () => {
    const tampered = msg.slice();
    tampered[tampered.length - 1]! ^= 0x01; // redirect money to a different destination
    const ok = xmssVerify(pk, tampered, sig);
    setResult(ok ? '😱 forged (this should never happen)' : '🛡️ Forgery rejected — changing even one bit of the destination breaks the signature.');
  };

  return (
    <div className="proof">
      <h4>Quantum-safe signature (XMSS over BLAKE2b-256)</h4>
      <p className="muted">
        Leaf <b>{sig.leaf}</b> of {2 ** proof.height}. Size {signatureBytes(proof.height).toLocaleString()} bytes. The vault stores the next allowed leaf, so this one-time key can never be used again.
        Message digits: <code>{digits(messageDigest(seed, sig.leaf, msg)).slice(0, 16).join(' ')} …</code>
      </p>
      <div className="action-row">
        <button className="secondary" onClick={reverify}>🔁 Check it again</button>
        <button className="secondary" onClick={forge}>🕵️ Try to forge it</button>
      </div>
      {result && <p className="note">{result}</p>}
      <details>
        <summary>All 67 hash chains ({totalSteps} verifier hashes)</summary>
        <div className="chains">
          {trace.map((c) => (
            <div key={c.chain} className="chain" title={`chain ${c.chain}: start ${c.start} → end ${c.end}`}>
              <span className="chain-n">{c.chain}</span>
              <span className="chain-bar">
                <span className="chain-sig" style={{ width: `${(c.digit / 15) * 100}%` }} />
                <span className="chain-ver" style={{ width: `${(c.verifierSteps / 15) * 100}%` }} />
              </span>
              <code>{short(c.end, 4)}</code>
            </div>
          ))}
        </div>
        <p className="muted">Teal = hashes the signer did (secret). Amber = hashes the smart contract does to reach the public key. A forger would need to go BACKWARDS through a hash — impossible even for a quantum computer.</p>
      </details>
    </div>
  );
}
