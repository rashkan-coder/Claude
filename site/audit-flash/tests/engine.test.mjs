// Tests du moteur — exécuter avec : node site/audit-flash/tests/engine.test.mjs
// Aucune dépendance externe.
import assert from 'node:assert/strict';
import { PARAMS } from '../params.js';
import {
  auditer, impotRevenu, impotSocietes, tmi, plafondPER, normaliserSaisie,
  coutEquivalentRemuneration, netDividendes, modeleRemuneration,
} from '../engine.js';

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) {
    failed += 1; console.log(`FAIL  ${name}\n      ${err.message}`);
  }
}
const near = (a, b, tol = 1) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b} (±${tol})`);

const base = {
  forme: 'sas', resultatFiscal: 120000, remuneration: 80000, dividendes: 20000,
  effectif: '1-10', masseSalariale: 150000, parts: 2, exercice: 'en_cours',
  dispositifs: { pee: 'non', pereco: 'non', interessement: 'non', participation: 'non', per: 'non' },
};

test('barème IR 2026 — 50 000 €, 1 part', () => {
  near(impotRevenu(50000, 1), (29579 - 11600) * 0.11 + (50000 - 29579) * 0.30, 0.01);
});
test('barème IR — quotient familial (2 parts = 2 × 1 part sur la moitié)', () => {
  near(impotRevenu(100000, 2), 2 * impotRevenu(50000, 1), 0.01);
});
test('TMI', () => {
  assert.equal(tmi(10000, 1), 0);
  assert.equal(tmi(29579, 1), 0.11);
  assert.equal(tmi(29580, 1), 0.30);
  assert.equal(tmi(200000, 1), 0.45);
});
test('IS : 15 % jusqu’à 42 500 €, 25 % au-delà', () => {
  near(impotSocietes(100000), 42500 * 0.15 + 57500 * 0.25, 0.01);
  assert.equal(impotSocietes(-5000), 0);
});
test('PFU 2026 = 31,4 % (SAS)', () => {
  const s = normaliserSaisie({ forme: 'sas' });
  near(netDividendes(10000, s), 6860, 0.01);
});
test('SARL TNS : dividendes au-delà de 10 % du capital + CCA soumis aux cotisations', () => {
  const s = normaliserSaisie({ forme: 'sarl', capitalCCA: 100000 });
  // 10 000 exonérés de cotisations (PS 18,6 %), 10 000 soumis (40 %), IR 12,8 % sur le tout
  near(netDividendes(20000, s), 20000 - 2560 - 1860 - 4000, 0.01);
});
test('plafonds d’abondement 2026 recalculés depuis le PASS', () => {
  const r = auditer(base);
  assert.equal(r.lignes.find((l) => l.id === 'pee').plafond, Math.round(0.08 * 48060));
  assert.equal(r.lignes.find((l) => l.id === 'pereco').plafond, Math.round(0.16 * 48060));
});
test('plafond PER salarié borné à 8 PASS N-1', () => {
  const s = normaliserSaisie({ forme: 'sas', remuneration: 2000000 });
  near(plafondPER(s), 0.10 * 8 * PARAMS.passN1, 0.01);
});
test('plafond PER TNS : 10 % + 15 % entre 1 et 8 PASS, maximum', () => {
  const s = normaliserSaisie({ forme: 'sarl', remuneration: 1000000 });
  near(plafondPER(s), 0.10 * 8 * 48060 + 0.15 * 7 * 48060, 0.01);
});
test('plancher PER TNS = 10 % PASS', () => {
  const s = normaliserSaisie({ forme: 'sarl', remuneration: 5000 });
  near(plafondPER(s), 4806, 0.01);
});
test('coût équivalent en salaire : hausse donnant exactement le net cible', () => {
  const s = normaliserSaisie(base);
  const cout = coutEquivalentRemuneration(s, 5000);
  // le coût d'un net de 5 000 € en salaire dépasse forcément 5 000 / (1 - 22 %) × 1,42
  assert.ok(cout > 5000 / 0.78 * 1.42);
  assert.ok(cout < 20000);
});
test('aucun gain négatif ; dispositifs actifs → 0 € et vert', () => {
  const r = auditer({ ...base, dispositifs: { pee: 'oui', pereco: 'oui', interessement: 'oui', participation: 'oui', per: 'oui' } });
  for (const id of ['pee', 'pereco', 'interessement', 'participation', 'per']) {
    const l = r.lignes.find((x) => x.id === id);
    assert.equal(l.statut, 'actif'); assert.equal(l.gain, 0);
  }
  for (const l of r.lignes) assert.ok(l.gain >= 0);
});
test('« je ne sais pas » → gris, potentiel affiché mais exclu du total', () => {
  const r = auditer({ ...base, dispositifs: { ...base.dispositifs, pereco: 'nsp' } });
  const l = r.lignes.find((x) => x.id === 'pereco');
  assert.equal(l.statut, 'inconnu');
  assert.ok(l.potentiel > 0);
  assert.equal(l.inclusTotal, false);
});
test('sans salarié : épargne salariale non évaluée', () => {
  const r = auditer({ ...base, effectif: '0' });
  for (const id of ['pee', 'pereco', 'interessement']) assert.equal(r.lignes.find((x) => x.id === id).statut, 'inconnu');
});
test('participation absente au-delà de 50 salariés → urgent', () => {
  const r = auditer({ ...base, effectif: '50-249' });
  const l = r.lignes.find((x) => x.id === 'participation');
  assert.equal(l.priorite, 'urgent');
  assert.equal(r.recommandations[0].id, 'participation');
});
test('statut et mix ne sont jamais additionnés dans le total', () => {
  const r = auditer(base);
  const inclus = r.lignes.filter((l) => l.inclusTotal && ['statut', 'mix'].includes(l.id));
  assert.ok(inclus.length <= 1);
  near(r.total, r.lignes.filter((l) => l.inclusTotal).reduce((a, l) => a + l.gain, 0), 0);
});
test('mix optimal jamais inférieur à la situation actuelle, rémunération ≥ plancher', () => {
  const r = auditer(base);
  const m = r.lignes.find((x) => x.id === 'mix').calc;
  assert.ok(m.optimal.total >= m.actuel.total);
  assert.ok(m.optimal.remuneration >= Math.min(base.remuneration, PARAMS.pass));
});
test('EI à l’IR : pas de mix ni de statut', () => {
  const r = auditer({ forme: 'ei', resultatFiscal: 90000, effectif: '1-10', masseSalariale: 30000, parts: 1, dispositifs: {} });
  assert.equal(r.lignes.find((x) => x.id === 'mix').statut, 'inconnu');
  assert.equal(r.lignes.find((x) => x.id === 'statut').statut, 'inconnu');
});
test('modèle assimilé salarié : net = 78 % du brut', () => {
  near(modeleRemuneration('assimile', 100000).net, 78000, 0.01);
});
test('3 recommandations max, leviers directs par gain décroissant, changement de statut en dernier', () => {
  const r = auditer(base);
  assert.ok(r.recommandations.length <= 3);
  const directs = r.recommandations.filter((l) => !l.structurel);
  for (let i = 1; i < directs.length; i += 1) assert.ok(directs[i - 1].gain >= directs[i].gain);
  assert.notEqual(r.recommandations[0].id, 'statut');
  assert.ok(!r.recommandations.map((l) => l.id).includes('statut')); // 3 leviers directs disponibles ici
});

test('compte courant : gain = intérêts au PFU − même somme en dividendes après IS', () => {
  const r = auditer({ ...base, cca: 'oui', ccaMontant: '100000' });
  const l = r.lignes.find((x) => x.id === 'cca');
  const i = 100000 * PARAMS.tauxInteretsCCA;
  const isEvite = i * 0.25; // résultat 120 k€ : tranche à 25 %
  near(l.gain, i * 0.686 - (i - isEvite) * 0.686, 1);
});
test('compte courant / domicile : lignes masquées si « Non » ou EI, vertes si déjà en place', () => {
  assert.ok(!auditer(base).lignes.some((x) => ['cca', 'domicile'].includes(x.id)));
  const r = auditer({ ...base, cca: 'remunere', domicile: 'avec_loyer' });
  assert.equal(r.lignes.find((x) => x.id === 'cca').statut, 'actif');
  assert.equal(r.lignes.find((x) => x.id === 'domicile').statut, 'actif');
  assert.ok(!auditer({ forme: 'ei', resultatFiscal: 50000, cca: 'oui', ccaMontant: '1000', domicile: 'sans_loyer' }).lignes.some((x) => ['cca', 'domicile'].includes(x.id)));
});
test('loyer à domicile : gain positif en SAS imposée à l’IS', () => {
  const l = auditer({ ...base, domicile: 'sans_loyer' }).lignes.find((x) => x.id === 'domicile');
  assert.equal(l.statut, 'inactif');
  assert.ok(l.gain > 0 && l.gain < PARAMS.loyerDomicile.loyerAnnuelHypothese);
});

console.log(`\n${passed} ok, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
