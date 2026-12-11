# Live deployment — Cardano Preprod (test ADA, no real value)

Written by `npm run demo:preprod` after every confirmed transaction (last update 2026-12-11T20:31:16.801Z).
The same script (`offchain/src/flows.ts`) runs on the local Plutus emulator in every CI run.

| # | Part | Step | Transaction |
|---|------|------|-------------|
| 1 | ADA vault | ADA vault created · 2-of-3 quantum-safe council · auto-staked | [bd0d43cb9cf9…](https://preprod.cexplorer.io/tx/bd0d43cb9cf93d2e38cdcd07758b2dd9df005065a978a1576560416c52efb189) |
| 2 | ADA vault | Private claim (2-of-3 attesters) · 30 ADA | [5417011bdd8a…](https://preprod.cexplorer.io/tx/5417011bdd8a5b6357626f2eaeafce122a9ddfc36998958f93f0f359df3f847f) |
| 3 | ADA vault | Top-up 5 ADA (family / donor) | [672ba86c9792…](https://preprod.cexplorer.io/tx/672ba86c9792c73f9203d1d59b21e04e2fd476f977caed4be53df7af53422474) |
| 4 | ADA vault | Compound staking rewards | skipped — no rewards yet (they start after ~2 epochs); run `cli compound` later |
| 5 | ADA vault | Receipt holder re-delegates the vault stake | [92138b1f17e5…](https://preprod.cexplorer.io/tx/92138b1f17e5fa6ada7a0cf77fe7171b83ec16b7bda164ca5dddcf07a26d9978) |
| 6 | ADA vault | Guardian rotates own XMSS key (1 signature) | [903bebc6801e…](https://preprod.cexplorer.io/tx/903bebc6801e3a5c53c31a5497be86cb7ddafe1711626fd29ef7c24545c2b6d9) |
| 7 | ADA vault | Social recovery: 2 helpers replace the owner’s lost key | [92cffd8e1982…](https://preprod.cexplorer.io/tx/92cffd8e198292e47138bff5c4a2f809beafc2c40f45afa5d7c612a067c82ffd) |
| 8 | ADA vault | Quantum-safe 2-of-3 council stops the vault (XMSS verified on-chain) | [c6ab92f91235…](https://preprod.cexplorer.io/tx/c6ab92f91235b6e81a9e3faf91f68b49fee4498e28dec93d583a34dfe099911e) |
| 9 | Dollar vault + pool | Minted 5,000 test dollars (Preprod stand-in for USDM) | [11e4404554e9…](https://preprod.cexplorer.io/tx/11e4404554e922ba4cfb7a26c9156c36e4a86651b9f06a4baeee6a0d9b0eeb81) |
| 10 | Dollar vault + pool | Dollar vault created · $1,000, $100 a month | [7d73aafb3284…](https://preprod.cexplorer.io/tx/7d73aafb32845bceddfa981fe3624e0604a707e74f522537f233adf1acda6a27) |
| 11 | Dollar vault + pool | Dollar claim · $200 | [79b4db113d77…](https://preprod.cexplorer.io/tx/79b4db113d77781d905bd7de57f2fff9744682e9738dc34923a26eb8025d294f) |
| 12 | Dollar vault + pool | Dollar donor pool created · $10 per student per month | [3dcd9a7ab4fd…](https://preprod.cexplorer.io/tx/3dcd9a7ab4fd586f55f5a889f9e3b5346cd5d90c71052ffa3bdf1949096b2717) |
| 13 | Dollar vault + pool | Donor gives $50 to the pool | [d9bfca1bd676…](https://preprod.cexplorer.io/tx/d9bfca1bd6769d1ad804e0e740c9ff796a24882cf8df2e48a6405a51b5babd56) |
| 14 | Dollar vault + pool | Manager enrolls the student vault | [49b5e876a103…](https://preprod.cexplorer.io/tx/49b5e876a103f720c7b88930e0f0fa20976aecbdf7372730848ea85305090c05) |
| 15 | Dollar vault + pool | Monthly drip · $10 from pool into the vault | [f22a5580d23f…](https://preprod.cexplorer.io/tx/f22a5580d23f3b89dc6263a6ecad5816e294261f7b4fe104b92ff02b0cd7282d) |
| 16 | Dollar vault + pool | Council stops the dollar vault · unvested dollars go home | [8d56bd9a3d10…](https://preprod.cexplorer.io/tx/8d56bd9a3d10def16af6067b6294748ace84cd9afd3ccb96f159f2315f499a46) |

## Scripts

- vault (spend): `e625c831fbfbee798fffa5da4d2d2a4169ea4ff299d535239141f188` · [address](https://preprod.cexplorer.io/address/addr_test1wrnztjp3l0a7u7v0l7ja5nfd9fqkn6j072va2dfrj9qlrzqc0sw9c)
- donor pool (spend): `4de96449d1721152b2f4fab04f5184c0b2466e38a25e173ee7086acd` · [address](https://preprod.cexplorer.io/address/addr_test1wpx7jezf69epz54j7natqn63snqty3nw8z39u9e7uuyx4ngp7exk4)
- fair draw (spend): `e9742ca38aea1da9e69ea674d4bcde99966930fb1f591cd62ccf03cf`
- demo wallet: [addr_test1qpj5v6ydvn…](https://preprod.cexplorer.io/address/addr_test1qpj5v6ydvnkeg3045rcq0qeupuvwzrt54u7ml8xzdrp5xgdqarlanxt90jgfe4nc84rndunrfufqnhdry7m0awte42aq442x2u)
