import { useMemo, useState } from 'react';
import {
  H, toHex, fromHex, utf8ToBytes, masterSeed, selectionSeed, rankApplicants, commitment,
  committeeCaptureProbability, formatAda,
} from '@kawacha/core';
import { xmssKeygen, xmssSign, xmssVerify, signatureBytes, letterKeyFromPhrase, sealLetter, openLetter, newRecoveryPhrase, KEM_SIZES } from '@kawacha/pq';
import { uintBE, concatBytes } from '@kawacha/core';
import { useApp } from '../lib/context';
import { Card } from './ui';
import { LIVE_CONFIRMED, LIVE_STEPS, MIDNIGHT, explorerTx, isHighlight } from '../lib/live';

export function Explore() {
  const { price } = useApp();
  return (
    <div className="explore-grid">
      <div className="span-all">
        <h1>How Kawacha works: check it yourself</h1>
        <p className="lead">Everything below runs in your browser with the same code the smart contracts use. Nothing is a picture: every hash and signature is computed live.</p>
      </div>
      <LiveProof />
      <HashChecker />
      <QuantumDemo />
      <SealedLetterDemo />
      <RotatingCodesDemo />
      <FairDraw />
      <Card>
        <h2>Rupee price (oracle with outlier filter)</h2>
        {!price ? <p>Loading…</p> : (
          <>
            <p>{price.live ? 'Live public price feeds' : 'Practice feeds (offline)'} → median, then drop anything more than 2σ from the median.</p>
            <table className="kv"><tbody>
              {price.sources.map((s) => <tr key={s.name}><th>{s.name}</th><td>Rs. {formatAda(s.microLkr)}</td></tr>)}
              <tr><th>Result</th><td><b>Rs. {formatAda(price.price)}</b> per ADA ({price.kept} kept, {price.dropped} dropped)</td></tr>
            </tbody></table>
          </>
        )}
      </Card>
      <Card>
        <h2>Why 2-of-3 attesters (and how to grow it)</h2>
        <p>If a bad actor controls 20% of possible attesters, the chance they capture the whole committee:</p>
        <table className="kv"><tbody>
          {[[3, 2], [5, 3], [9, 6]].map(([n, k]) => <tr key={n}><th>{k}-of-{n}</th><td>{(committeeCaptureProbability(0.2, n!, k!) * 100).toFixed(3)}%</td></tr>)}
        </tbody></table>
        <p className="muted">Monthly allowance claims use fast Ed25519 attesters; the vault’s long-term control (cancel / rotate) uses the quantum-safe key. Security matches risk.</p>
      </Card>
    </div>
  );
}

function HashChecker() {
  const [text, setText] = useState('KWC1');
  const [expected, setExpected] = useState('');
  const isHex = /^(0x)?([0-9a-fA-F]{2})+$/.test(text.trim());
  const out = useMemo(() => {
    try {
      return toHex(H(isHex ? fromHex(text.trim()) : utf8ToBytes(text)));
    } catch {
      return '';
    }
  }, [text, isHex]);
  const match = expected.trim() ? out === expected.trim().toLowerCase().replace(/^0x/, '') : null;
  return (
    <Card>
      <h2>Check any hash yourself (BLAKE2b-256, Cardano’s hash)</h2>
      <label className="field"><span>Data ({isHex ? 'hex' : 'text'})</span><textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <p><code className="break">{out}</code></p>
      <label className="field"><span>Expected hash (paste from the explorer)</span><input value={expected} onChange={(e) => setExpected(e.target.value)} /></label>
      {match !== null && <p className={match ? 'ok' : 'error'}>{match ? '✅ Hash is correct' : '❌ Does not match'}</p>}
    </Card>
  );
}

function QuantumDemo() {
  const [state, setState] = useState<{ ms: number; ok: boolean; forged: boolean; bytes: number } | null>(null);
  const run = () => {
    const t0 = performance.now();
    const kp = xmssKeygen(H(utf8ToBytes(String(Math.random()))), H(utf8ToBytes('demo')), 4);
    const msg = utf8ToBytes('KWC1 send unvested savings back to grandma');
    const sig = xmssSign(kp, 0, msg);
    const ok = xmssVerify(kp.publicKey, msg, sig);
    const forged = xmssVerify(kp.publicKey, utf8ToBytes('KWC1 send unvested savings to a thief'), sig);
    setState({ ms: performance.now() - t0, ok, forged, bytes: signatureBytes(4) });
  };
  return (
    <Card>
      <h2>Quantum-safe signature, live</h2>
      <p>Today’s wallets use elliptic-curve keys that a large quantum computer could break (Shor’s algorithm). Kawacha’s guardian key uses only hashing — the one thing quantum computers cannot meaningfully speed up (Grover only halves the security bits: 256 → 128).</p>
      <p>Measured inside the Cardano validator:</p>
      <table className="kv"><tbody>
        <tr><th>One guardian signature</th><td>~11% of a transaction’s CPU budget, ~25% of memory</td></tr>
        <tr><th>2-of-3 family council (cancel)</th><td>23% CPU · 51% memory</td></tr>
        <tr><th>Social recovery (2 helpers)</th><td>23% CPU · 50% memory</td></tr>
      </tbody></table>
      <p className="muted">Each guardian’s one-time-key counter is stored in the vault itself, so a key can never be used twice — even if someone restores an old phone backup.</p>
      <button className="primary" onClick={run}>Make a key, sign, verify, try to forge</button>
      {state && <p className="note">Key + signature + verify in {state.ms.toFixed(0)} ms · {state.bytes} bytes · valid: {state.ok ? '✅' : '❌'} · forgery accepted: {state.forged ? '😱 yes' : '🛡️ no'}</p>}
    </Card>
  );
}

function FairDraw() {
  const [applicants, setApplicants] = useState('Nimal\nFathima\nKavindu\nPriya\nAshan\nDilani');
  const [secrets, setSecrets] = useState('board-member-1-secret\nauditor-secret\nstudent-union-secret');
  const [winners, setWinners] = useState(2);
  const r = useMemo(() => {
    const reveals = secrets.split('\n').map((s) => s.trim()).filter(Boolean).map((s) => H(utf8ToBytes(s)));
    if (reveals.length === 0) return null;
    const master = masterSeed(reveals, utf8ToBytes('scholarship-2026'));
    const ids = applicants.split('\n').map((s) => s.trim()).filter(Boolean);
    const idHex = ids.map((n) => toHex(H(utf8ToBytes(n))));
    const ranked = rankApplicants(selectionSeed(master), idHex, winners).map((x) => ({ ...x, name: ids[idHex.indexOf(x.id)] }));
    const commits = reveals.map((rv, i) => toHex(commitment(rv, utf8ToBytes(`member-${i}`))));
    return { master: toHex(master), ranked, commits };
  }, [applicants, secrets, winners]);
  return (
    <Card>
      <h2>Fair scholarship draw (commit–reveal randomness)</h2>
      <p>Each committee member first locks a hidden secret on-chain, then reveals it. The result mixes all secrets, so nobody — not even the organiser — can pick the winners. A member who hides their secret loses their deposit.</p>
      <div className="two-col">
        <label className="field"><span>Applicants (one per line)</span><textarea rows={6} value={applicants} onChange={(e) => setApplicants(e.target.value)} /></label>
        <label className="field"><span>Committee secrets</span><textarea rows={6} value={secrets} onChange={(e) => setSecrets(e.target.value)} /></label>
      </div>
      <label className="field inline"><span>Scholarships</span><input type="number" min={1} value={winners} onChange={(e) => setWinners(Math.max(1, Number(e.target.value)))} /></label>
      {r && (
        <>
          <p className="muted">Master seed (same formula as validators/draw.ak): <code className="break">{r.master}</code></p>
          <ol className="ranking">{r.ranked.map((x) => <li key={x.id} className={x.selected ? 'win' : ''}>{x.selected ? '🏆 ' : ''}{x.name} <code>{x.score.slice(0, 10)}…</code></li>)}</ol>
          <p className="muted">Change any single secret and the whole ranking changes. That is what makes it fair.</p>
        </>
      )}
    </Card>
  );
}

function SealedLetterDemo() {
  const [out, setOut] = useState<string>('');
  const run = () => {
    const t0 = performance.now();
    const student = letterKeyFromPhrase(newRecoveryPhrase());
    const stranger = letterKeyFromPhrase(newRecoveryPhrase());
    const letter = sealLetter(student.publicKey, { v: 1, from: 'University of Kelaniya', purpose: 'demo', createdAt: Date.now() }, utf8ToBytes('Enrolled 2026 · income band 2'));
    const text = new TextDecoder().decode(openLetter(student.secretKey, letter));
    let strangerOk = false;
    try { openLetter(stranger.secretKey, letter); strangerOk = true; } catch { /* expected */ }
    let fakeOk = false;
    try { openLetter(student.secretKey, { ...letter, header: { ...letter.header, from: 'Fake University' } }); fakeOk = true; } catch { /* expected */ }
    setOut(`Opened by the student: "${text}" · a stranger could open it: ${strangerOk ? '😱 yes' : '🛡️ no'} · a forged sender name accepted: ${fakeOk ? '😱 yes' : '🛡️ no'} · capsule ${KEM_SIZES.cipherText} bytes · ${(performance.now() - t0).toFixed(0)} ms`);
  };
  return (
    <Card>
      <h2>Quantum-safe sealed letter (ML-KEM-1024)</h2>
      <p>Universities send each student their credential in a letter only the student’s phone can open. Today’s encryption (RSA, elliptic curves) can be recorded now and broken later by a quantum computer — “harvest now, decrypt later”. ML-KEM-1024 (NIST FIPS 203) is built to resist that.</p>
      <button className="primary" onClick={run}>Seal a letter, open it, try a stranger, try a forgery</button>
      {out && <p className="note">{out}</p>}
    </Card>
  );
}

function RotatingCodesDemo() {
  const [secret, setSecret] = useState('nethmi-private-key');
  const tag = toHex(H(utf8ToBytes('demo-vault-tag')));
  const sk = H(utf8ToBytes(secret));
  const rows = [0, 1, 2, 3].map((p) => {
    const nym = toHex(H(concatBytes(utf8ToBytes('kawacha:nym:v2'), sk, fromHex(tag), uintBE(p, 8))));
    const rec = toHex(H(concatBytes(utf8ToBytes('kawacha:elig:v2'), fromHex(tag), uintBE(p, 8), fromHex(nym))));
    return { p, nym, rec };
  });
  return (
    <Card>
      <h2>A new private code every month</h2>
      <p>Each month the student’s proof uses a fresh code made from their secret key. The public record looks random, can’t be computed by outsiders, and can’t be linked to last month’s — so nobody can follow a student’s claims over time.</p>
      <label className="field"><span>Student’s secret (stays on the phone)</span><input value={secret} onChange={(e) => setSecret(e.target.value)} /></label>
      <table className="kv"><tbody>
        {rows.map((r) => <tr key={r.p}><th>Month {r.p + 1}</th><td>code <code>{r.nym.slice(0, 10)}…</code><br />public record <code>{r.rec.slice(0, 10)}…</code></td></tr>)}
      </tbody></table>
    </Card>
  );
}

function LiveProof() {
  const parts = [
    { key: 'ada', title: 'Growing-ADA vault', note: 'Auto-staked, claimed privately, then quantum-safe key rotation, social recovery and a 2-of-3 council stop.' },
    { key: 'dollars', title: 'Steady-dollar vault and donor pool', note: 'Test dollars (USDM stand-in), a $1,000 vault, a claim, a school pool with a monthly drip, and a council stop.' },
  ] as const;
  return (
    <Card className="span-all">
      <h2>Live on Cardano Preprod — {LIVE_CONFIRMED} real transactions</h2>
      <p>
        Not a simulation: each line below is a transaction accepted by real Cardano nodes. Click one to open it in the explorer.
        The ⭐ ones verified <b>quantum-safe XMSS signatures inside a Plutus V3 contract</b>.
      </p>
      <div className="live-parts">
      {parts.map((p) => (
        <div key={p.key} className="live-part">
          <h3>{p.title}</h3>
          <p className="muted">{p.note}</p>
          <ol className="live-list">
            {LIVE_STEPS.filter((s) => s.part === p.key).map((s) => (
              <li key={s.label + (s.hash ?? '')}>
                {s.hash ? (
                  <a href={explorerTx(s.hash)} target="_blank" rel="noreferrer">
                    {isHighlight(s) ? '⭐ ' : ''}
                    {s.label} <code>{s.hash.slice(0, 10)}…</code>
                  </a>
                ) : (
                  <span className="muted">
                    {s.label} — {s.skipped}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      ))}
      </div>
      {MIDNIGHT && (
        <div className="live-part">
          <h3>Midnight Preview: private eligibility proof</h3>
          <p className="muted">
            Contract <code>{MIDNIGHT.contractAddress.slice(0, 16)}…</code> on Midnight Preview (ledger 9). The student proved
            eligibility in zero knowledge: the vault id, holder key and monthly pseudonym never left their device.
          </p>
          <ol className="live-list">
            {MIDNIGHT.steps.map((s) => (
              <li key={s.step}>
                {s.step === 'proveEligibility' ? '⭐ ' : ''}
                {s.step} {s.txId ? <code>{s.txId.slice(0, 12)}…</code> : null}
                {s.note ? <span className="muted"> — {s.note}</span> : null}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  );
}
