// Primitives de calcul : IR du foyer, IS, rémunération assimilé salarié / TNS,
// dividendes. Fonctions pures, sans DOM — testables sous Node.
import { PARAMS as P } from "./params.js";

const clamp0 = (x) => (x > 0 ? x : 0);

// --- Impôt sur le revenu -----------------------------------------------
function irBareme(revenuParPart) {
  let impot = 0;
  let bas = 0;
  for (const t of P.baremeIR) {
    if (revenuParPart > bas) impot += (Math.min(revenuParPart, t.jusqua) - bas) * t.taux;
    bas = t.jusqua;
  }
  return impot;
}

// IR du foyer (barème, plafonnement du QF, décote). rni = revenu net imposable.
export function irFoyer(rni, parts, couple) {
  rni = clamp0(rni);
  const partsBase = couple ? 2 : 1;
  const brutParts = irBareme(rni / parts) * parts;
  const brutBase = irBareme(rni / partsBase) * partsBase;
  const demiPartsSup = Math.max(0, (parts - partsBase) * 2);
  let impot = Math.max(brutParts, brutBase - demiPartsSup * P.plafondDemiPart);
  const d = couple ? P.decote.couple : P.decote.seul;
  const seuil = d / P.decote.taux; // impôt au-delà duquel la décote s'annule
  if (impot < seuil) impot = Math.max(0, impot - (d - P.decote.taux * impot));
  return impot;
}

export function tmi(rni, parts) {
  const rpp = rni / parts;
  let bas = 0;
  for (const t of P.baremeIR) {
    if (rpp <= t.jusqua) return t.taux;
    bas = t.jusqua;
  }
  return 0.45;
}

// --- Impôt sur les sociétés --------------------------------------------
export function isSociete(base, tauxReduit = true) {
  base = clamp0(base);
  if (!tauxReduit) return base * P.IS.tauxNormal;
  const r = Math.min(base, P.IS.seuilReduit);
  return r * P.IS.tauxReduit + (base - r) * P.IS.tauxNormal;
}
export function tauxMarginalIS(base, tauxReduit = true) {
  return tauxReduit && base < P.IS.seuilReduit ? P.IS.tauxReduit : P.IS.tauxNormal;
}

// --- Assimilé salarié ----------------------------------------------------
export function assimile(brut) {
  const a = P.assimile;
  brut = clamp0(brut);
  const t1 = Math.min(brut, P.PASS);
  const t2 = Math.min(Math.max(0, brut - P.PASS), (a.plafondT2 - 1) * P.PASS);
  const t3 = Math.max(0, brut - a.plafondT2 * P.PASS);
  const patronal = t1 * a.patronalT1 + t2 * a.patronalT2 + t3 * 0.35;
  const salarial = t1 * a.salarialT1 + t2 * a.salarialT2 + t3 * 0.10;
  const net = brut - salarial;
  return {
    brut, patronal, salarial, net,
    netImposable: net + brut * a.csgNonDeductible,
    cout: brut + patronal,
    social: patronal + salarial,
  };
}
// Brut correspondant à un coût employeur donné (bisection).
export function assimileDepuisCout(cout) {
  let lo = 0, hi = Math.max(1, cout);
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (assimile(m).cout > cout) hi = m; else lo = m;
  }
  return assimile(lo);
}

// --- TNS -----------------------------------------------------------------
export function cotisationsTNS(remNette) {
  const pts = P.tnsCotisations;
  remNette = clamp0(remNette);
  for (let i = 1; i < pts.length; i++) {
    if (remNette <= pts[i][0]) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      return y0 + ((remNette - x0) * (y1 - y0)) / (x1 - x0);
    }
  }
  const [xl, yl] = pts[pts.length - 1];
  return yl + (remNette - xl) * P.tnsPenteAuDela;
}
export function tns(remNette) {
  remNette = clamp0(remNette);
  const cot = cotisationsTNS(remNette);
  return {
    brut: remNette, net: remNette, social: cot, cout: remNette + cot,
    netImposable: remNette + (remNette + cot) * P.tnsCsgNonDeductible,
  };
}
export function tnsDepuisCout(cout) {
  let lo = 0, hi = Math.max(1, cout);
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (tns(m).cout > cout) hi = m; else lo = m;
  }
  return tns(lo);
}

export function indemnitesKm(km, cv, electrique) {
  const b = P.baremeKm[Math.min(7, Math.max(3, Math.round(cv || 5)))];
  const [a, c] = km <= 5000 ? b[0] : km <= 20000 ? b[1] : b[2];
  return (km * a + c) * (electrique ? 1.2 : 1);
}
