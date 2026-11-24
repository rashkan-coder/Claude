// Tests du moteur : node --test site/audit-remuneration/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { irFoyer, isSociete, assimile, indemnitesKm } from "../fiscal.js";
import { auditer } from "../engine.js";
import { lireGrandLivreTexte, analyserGrandLivre, analyserAvis, num } from "../parsers.js";

test("IR : barème 2026 et quotient familial", () => {
  assert.equal(Math.round(irFoyer(11600, 1, false)), 0);
  // 40 000 € seul : (29 579-11 600)×11 % + (40 000-29 579)×30 % = 1 977,69 + 3 126,30
  assert.equal(Math.round(irFoyer(40000, 1, false)), 5104);
  // Plafonnement : 2 demi-parts supplémentaires plafonnées à 2 × 1 807 €
  const sansEnfant = irFoyer(200000, 2, true), avec = irFoyer(200000, 3, true);
  assert.equal(Math.round(sansEnfant - avec), 2 * 1807);
});

test("IS : 15 % jusqu'à 42 500 € puis 25 %", () => {
  assert.equal(isSociete(42500), 6375);
  assert.equal(isSociete(100000), 6375 + 57500 * 0.25);
});

test("Assimilé salarié : net ≈ 79 % du brut, coût ≈ 139 %", () => {
  const r = assimile(40000);
  assert.ok(r.net / 40000 > 0.77 && r.net / 40000 < 0.81);
  assert.ok(r.cout / 40000 > 1.37 && r.cout / 40000 < 1.42);
});

test("IK : 5 CV, 4 000 km = 2 544 € (exemple service-public)", () => {
  assert.equal(Math.round(indemnitesKm(4000, 5, false)), 2544);
});

test("Nombres français", () => {
  assert.equal(num("1 234,56"), 1234.56);
  assert.equal(num("1.234,56"), 1234.56);
  assert.equal(num("(500,00)"), -500);
});

test("Grand livre FEC d'exemple", () => {
  const ec = lireGrandLivreTexte(fs.readFileSync(new URL("../exemple-grand-livre-FEC.txt", import.meta.url), "utf8"));
  const g = analyserGrandLivre(ec);
  assert.equal(g.ca, 336000);
  assert.equal(Math.round(g.salaireDirigeant), 48000);
  assert.equal(g.dividendes, 30000);
  assert.equal(g.IS, 14000);
});

test("Avis d'imposition", () => {
  const a = analyserAvis("Situation de famille : Marié(e)s Nombre de parts : 2,50 Revenu imposable 81 200 Revenu fiscal de référence 81 200 Plafond pour les cotisations versées en 2026 Déclarant 1 5 890 Déclarant 2 4 710");
  assert.equal(a.parts, 2.5);
  assert.equal(a.revenuImposable, 81200);
  assert.equal(a.couple, true);
  assert.equal(a.plafondPER, 10600);
});

test("Audit : l'optimum ne coûte jamais plus que la situation actuelle, à net égal", () => {
  for (const forme of ["sas", "sarl_maj", "sarl_min"]) {
    const r = auditer({ forme, resultatAvantIS: 90000, remDirigeant: 45000, dividendes: 20000, reserves: 40000,
      capitalEtCCA: 10000, effectif: 2, masseSalariale: 50000, autresRevenus: 20000, parts: 2, couple: true, garderMinimumRetraite: true });
    assert.ok(r.opt.total <= r.actuel.total + 1, forme);
    assert.ok(Math.abs(r.opt.net - r.cible) < 60, `${forme} net ${r.opt.net} vs ${r.cible}`);
    assert.ok(r.totalMontant >= 0);
  }
});

test("Chômage : date de fin = début + 548 jours avant 53 ans", () => {
  const r = auditer({ forme: "sas", resultatAvantIS: 60000, remDirigeant: 20000, autresRevenus: 30000, parts: 1,
    chomage: { are: true, dateDebut: "2026-01-01", age: 40 }, aujourdhui: "2026-06-01" });
  assert.equal(r.chomage.fin.toISOString().slice(0, 10), "2027-07-03");
});

test("Sans salarié : épargne salariale non comptée", () => {
  const r = auditer({ forme: "sas", resultatAvantIS: 80000, remDirigeant: 30000, effectif: 0, autresRevenus: 0, parts: 1 });
  const ep = r.leviers.filter((l) => l.categorie === "Épargne salariale");
  assert.ok(ep.length && ep.every((l) => l.statut !== "inclus"));
});
