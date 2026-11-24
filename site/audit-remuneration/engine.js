// Moteur de l'audit : scénarios de rémunération, optimisation du mix
// salaire/dividendes, comparaison des formes sociales et chiffrage des leviers.
// Fonctions pures — aucune dépendance au DOM.
import { PARAMS as P } from "./params.js";
import {
  irFoyer, tmi, isSociete, tauxMarginalIS, assimile, tns, tnsDepuisCout,
  cotisationsTNS, indemnitesKm,
} from "./fiscal.js";

export const FORMES = {
  sas: { label: "SAS / SASU", court: "SAS", regime: "assimile" },
  sarl_min: { label: "SARL — gérant minoritaire", court: "SARL min.", regime: "assimile" },
  sarl_maj: { label: "SARL / EURL à l'IS — gérant majoritaire", court: "SARL / EURL IS", regime: "tns_is" },
  ei_ir: { label: "Entreprise individuelle / EURL à l'IR", court: "EI / EURL IR", regime: "tns_ir" },
};

const z = () => ({ IS: 0, IR: 0, social: 0 });
const sum = (t) => t.IS + t.IR + t.social;
const abatt10 = (x) => Math.max(0, x - Math.min(0.1 * x, P.abattement10Plafond));

// --- Contexte -------------------------------------------------------------
// Construit le contexte de calcul à partir des données saisies/extraites.
export function contexte(d) {
  const regime = FORMES[d.forme]?.regime || "assimile";
  const remActuelle = remuneration(regime, d.remDirigeant || 0);
  const E = (d.resultatAvantIS || 0) + (regime === "tns_ir" ? (d.chargesDirigeant || 0) : remActuelle.cout);
  return {
    d, regime, E,
    autres: Math.max(0, d.autresRevenus || 0),
    parts: d.parts || 1,
    couple: !!d.couple,
    reserves: Math.max(0, d.reserves || 0),
    seuilTNS: 0.1 * Math.max(0, d.capitalEtCCA || 0),
    isReduit: d.isReduit !== false,
    remMin: d.garderMinimumRetraite ? P.brutMin4Trimestres : 0,
  };
}

function remuneration(regime, montant) {
  return regime === "assimile" ? assimile(montant) : tns(montant);
}

// --- Scénario : une rémunération + des dividendes ----------------------------
export function scenario(ctx, regime, rem, D) {
  const irAutres = irFoyer(ctx.autres, ctx.parts, ctx.couple);
  if (regime === "tns_ir") {
    // Entreprise à l'IR : tout le bénéfice est imposé chez l'exploitant.
    const r = tnsDepuisCout(ctx.E);
    const imp = r.netImposable; // BIC/BNC : pas d'abattement de 10 %
    const IR = irFoyer(ctx.autres + imp, ctx.parts, ctx.couple) - irAutres;
    const taxes = { IS: 0, IR, social: r.social };
    return { regime, rem: r.net, D: 0, r, net: r.net - IR, taxes, total: sum(taxes), retenu: 0, base: 0, faisable: true };
  }
  const r = remuneration(regime, rem);
  const base = ctx.E - r.cout;
  const IS = isSociete(base, ctx.isReduit);
  const post = base - IS;
  const faisable = D <= post + ctx.reserves + 1 && base >= -1;
  const salImp = abatt10(r.netImposable);
  const irSal = irFoyer(ctx.autres + salImp, ctx.parts, ctx.couple);

  // Dividendes : part soumise aux prélèvements sociaux vs cotisations TNS (> 10 %).
  let ps, cotDiv = 0;
  if (regime === "tns_is") {
    const exces = Math.max(0, D - ctx.seuilTNS);
    cotDiv = cotisationsTNS(r.net + exces) - cotisationsTNS(r.net);
    ps = (D - exces) * P.dividendes.ps;
  } else ps = D * P.dividendes.ps;
  // Option PFU ou barème : on retient la moins chère pour le foyer.
  const irPFU = irSal + D * P.dividendes.pfuIR;
  const irBar = irFoyer(
    ctx.autres + salImp + D * (1 - P.dividendes.abattementBareme) - D * P.dividendes.csgDeductible,
    ctx.parts, ctx.couple);
  const optionBareme = D > 0 && irBar < irPFU;
  const IR = Math.min(irPFU, irBar) - irAutres;

  const taxes = { IS, IR, social: r.social + ps + cotDiv };
  const net = r.net + D - IR - ps - cotDiv;
  return { regime, rem, D, r, net, taxes, total: sum(taxes), retenu: post - D, base, faisable, optionBareme };
}

// Dividendes nécessaires pour atteindre un revenu net cible, à rémunération donnée.
function dividendesPour(ctx, regime, rem, cible) {
  const s0 = scenario(ctx, regime, rem, 0);
  if (s0.net >= cible) return s0.net - cible < 50 ? s0 : null; // déjà au-dessus : hors cible
  let lo = 0, hi = Math.max(1000, cible * 3);
  for (let i = 0; i < 45; i++) {
    const m = (lo + hi) / 2;
    if (scenario(ctx, regime, rem, m).net < cible) lo = m; else hi = m;
  }
  return scenario(ctx, regime, rem, hi);
}

function remMax(ctx, regime) {
  // Rémunération maximale finançable par l'enveloppe.
  let lo = 0, hi = Math.max(1, ctx.E);
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (remuneration(regime, m).cout > ctx.E) hi = m; else lo = m;
  }
  return lo;
}

// Optimum : minimise les prélèvements totaux pour un même revenu net cible.
export function optimiser(ctx, regime, cible, avecCourbe = false) {
  if (regime === "tns_ir") {
    const s = scenario(ctx, regime, 0, 0);
    return { best: s, courbe: [] };
  }
  const max = remMax(ctx, regime);
  const min = Math.min(ctx.remMin, max);
  const N = 90;
  let best = null;
  const courbe = [];
  const essai = (rem) => {
    const s = dividendesPour(ctx, regime, rem, cible);
    if (!s || !s.faisable) return null;
    if (!best || s.total < best.total) best = s;
    return s;
  };
  for (let i = 0; i <= N; i++) {
    const rem = min + ((max - min) * i) / N;
    const s = essai(rem);
    if (s && avecCourbe) courbe.push({ rem, total: s.total, IS: s.taxes.IS, IR: s.taxes.IR, social: s.taxes.social });
  }
  if (best) {
    const pas = (max - min) / N;
    const c = best.rem;
    for (let j = -10; j <= 10; j++) essai(Math.min(max, Math.max(min, c + (pas * j) / 10)));
  }
  return { best, courbe };
}

// --- Audit complet -----------------------------------------------------------
export function auditer(d) {
  const ctx = contexte(d);
  const regime = ctx.regime;
  const actuel = regime === "tns_ir"
    ? scenario(ctx, regime, 0, 0)
    : scenario(ctx, regime, d.remDirigeant || 0, d.dividendes || 0);
  const cible = actuel.net;

  const { best: opt0, courbe } = optimiser(ctx, regime, cible, true);
  const opt = opt0 && opt0.total < actuel.total ? opt0 : actuel;

  const leviers = [];

  // 1. Mix rémunération / dividendes
  const gMix = diff(actuel.taxes, opt.taxes);
  leviers.push({
    id: "mix", categorie: "Mix rémunération", titre: "Mix rémunération / dividendes optimisé",
    gain: gMix, statut: regime === "tns_ir" ? "non_applicable" : "inclus",
    resume: regime === "tns_ir"
      ? "À l'IR, tout le bénéfice est imposé chez vous : il n'y a pas d'arbitrage salaire/dividendes. Voir la comparaison des formes sociales."
      : `Pour le même revenu net (${eurs(cible)}), ${libRem(regime)} ${eurs(opt.rem)} et ${eurs(opt.D)} de dividendes au lieu de ${eurs(actuel.rem)} et ${eurs(actuel.D)}.`,
    details: regime === "tns_ir" ? [] : [
      ["Rémunération actuelle", eurs(actuel.rem)], ["Rémunération optimisée", eurs(opt.rem)],
      ["Dividendes actuels", eurs(actuel.D)], ["Dividendes optimisés", eurs(opt.D)],
      ["Revenu net conservé", eurs(cible)],
      ["Option dividendes", opt.optionBareme ? "barème progressif" : "PFU 31,4 %"],
    ],
    conditions: [
      "Une rémunération plus faible réduit les droits retraite, les indemnités journalières et la prévoyance.",
      regime === "tns_is" ? "Gérant majoritaire : dividendes au-delà de 10 % du capital, primes et comptes courants soumis aux cotisations TNS." : "Dividendes versés après approbation des comptes, dans la limite du bénéfice distribuable.",
    ],
  });

  // Canal marginal : coût fiscal de 1 € net servi au dirigeant via le mix optimisé.
  const tIS = regime === "tns_ir" ? 0 : tauxMarginalIS(opt.base, ctx.isReduit);
  const besoins = [];
  const L = [];

  // 2. Charges personnelles prises en charge par la société
  const b = d.bureau || {};
  if (b.actif) {
    const quote = b.surfaceTotale > 0 ? Math.min(1, (b.surfacePro || 0) / b.surfaceTotale) : 0;
    if (b.statut === "proprietaire") {
      const X = (b.surfacePro || 0) * (b.loyerMarcheM2 || 0) * 12;
      const rni = ctx.autres;
      const irF = irFoyer(rni + X * (1 - P.abattementMicroFoncier), ctx.parts, ctx.couple) - irFoyer(rni, ctx.parts, ctx.couple);
      const psF = X * (1 - P.abattementMicroFoncier) * P.psFoncier;
      L.push(mkLevier("bureau", "Charges personnelles", "Location d'un bureau à domicile à la société", X, X - irF - psF,
        { IS: -tIS * X, IR: irF, social: psF }, b.dejaEnPlace,
        `Bail professionnel sur ${b.surfacePro || 0} m² à ${eurs(b.loyerMarcheM2 || 0)}/m²/mois : la société déduit ${eurs(X)} de loyer, vous le déclarez en revenus fonciers (micro-foncier).`,
        ["Loyer au prix du marché, bail écrit, pièce réellement dédiée.", "La part louée perd l'exonération de plus-value de la résidence principale.", "Revenus fonciers : abattement de 30 % puis IR + prélèvements sociaux 17,2 %."]));
    } else {
      const X = ((b.loyerMensuel || 0) + (b.chargesMensuelles || 0)) * 12 * quote;
      L.push(mkLevier("bureau", "Charges personnelles", "Quote-part du loyer et des charges du domicile", X, X,
        { IS: -tIS * X, IR: 0, social: 0 }, b.dejaEnPlace,
        `${Math.round(quote * 100)} % de la surface (${b.surfacePro || 0} m² sur ${b.surfaceTotale || 0} m²) affectée à l'activité : ${eurs(X)} par an de loyer et charges pris en charge par la société.`,
        ["Sous-location ou convention de mise à disposition à prix coûtant (accord du bailleur).", "Quote-part justifiée par la surface réellement dédiée."]));
    }
  }

  const ik = d.ik || {};
  const vehicule = d.vehicule || {};
  if (ik.actif && !vehicule.actif) {
    const brutIK = indemnitesKm(ik.km || 0, ik.cv || 5, ik.electrique);
    const X = Math.max(0, brutIK - (ik.dejaRembourse || 0));
    L.push(mkLevier("ik", "Charges personnelles", "Indemnités kilométriques", X, X,
      { IS: -tIS * X, IR: 0, social: 0 }, X <= 0,
      `${(ik.km || 0).toLocaleString("fr-FR")} km professionnels en ${ik.cv || 5} CV${ik.electrique ? " électrique (+20 %)" : ""} : ${eurs(brutIK)} d'IK au barème${ik.dejaRembourse ? `, dont ${eurs(ik.dejaRembourse)} déjà remboursés` : ""}. Exonérées de charges et d'IR, déductibles pour la société.`,
      ["Véhicule personnel, carnet de bord (dates, trajets, motifs).", "Incompatible avec un véhicule de société pour les mêmes trajets."]));
  }

  if (d.frais?.montant > 0) {
    const X = d.frais.montant;
    L.push(mkLevier("frais", "Charges personnelles", "Téléphone, internet et matériel pris en charge", X, X,
      { IS: -tIS * X, IR: 0, social: 0 }, false,
      `${eurs(X)} par an de frais aujourd'hui payés personnellement (forfait mobile, box, ordinateur…) pris en charge directement par la société.`,
      ["Usage principalement professionnel ; l'usage privé raisonnable est toléré."]));
  }

  if (vehicule.actif && regime !== "tns_ir") {
    const prix = vehicule.prixTTC || 0;
    const X = vehicule.coutAnnuel || 0;
    let AN = P.vehicule.tauxAN * prix;
    if (vehicule.electrique) AN -= Math.min(AN * P.vehicule.abattementElec, P.vehicule.plafondAbattementElec);
    AN = Math.max(0, AN);
    const r0 = remuneration(regime, opt.rem), r1 = remuneration(regime, opt.rem + AN);
    const socialAN = regime === "assimile" ? r1.social - r0.social : cotisationsTNS(opt.rem + AN) - cotisationsTNS(opt.rem);
    const impAN = abatt10(r1.netImposable) - abatt10(r0.netImposable);
    const irAN = irFoyer(ctx.autres + abatt10(r0.netImposable) + impAN, ctx.parts, ctx.couple) - irFoyer(ctx.autres + abatt10(r0.netImposable), ctx.parts, ctx.couple);
    const plafond = vehicule.electrique ? P.plafondAmortVehicule.electrique : P.plafondAmortVehicule.thermique;
    const nonDed = Math.max(0, prix - plafond) / 5;
    L.push(mkLevier("vehicule", "Avantages en nature", "Véhicule de société (avantage en nature)", X, X,
      { IS: -tIS * (X - nonDed), IR: irAN, social: socialAN }, false,
      `La société supporte ${eurs(X)} par an de coût du véhicule ; vous êtes imposé sur un avantage en nature forfaitaire de ${eurs(AN)}${vehicule.electrique ? " (abattement véhicule électrique)" : ""}.`,
      ["Avantage en nature déclaré en paie (15 % du coût d'achat TTC par an, 20 % avec carburant).", `Amortissement déductible plafonné à ${eurs(plafond)}.`, "Remplace les indemnités kilométriques."]));
  }

  // 3. Épargne salariale
  const e = d.epargne || {};
  const eff = d.effectif || 0;
  const epargnePossible = regime !== "tns_ir";
  const statutEp = eff >= 250 ? "non_eligible" : eff < 1 ? "a_verifier" : "inclus";
  const noteEff = eff < 1
    ? "Votre société n'a pas de salarié déclaré : le dirigeant ne peut en principe bénéficier de ces dispositifs qu'avec au moins un salarié. Gain non compté dans le total."
    : null;
  const csg = P.csgCrdsEpargneSalariale;
  const fsAb = eff < 50 ? 0 : P.forfaitSocial.normal;
  if (epargnePossible) {
    const remDirBrut = regime === "assimile" ? (d.remDirigeant || 0) : (d.remDirigeant || 0);
    const part = remDirBrut + (d.masseSalariale || 0) > 0 ? remDirBrut / (remDirBrut + (d.masseSalariale || 0)) : 1;
    const plafondGlobal = P.plafonds.interessementGlobal * ((d.masseSalariale || 0) + remDirBrut);
    const defInt = Math.min(P.plafonds.interessementIndividuel * P.PASS, plafondGlobal * part);
    const Xi = e.montantInteressement != null ? e.montantInteressement : Math.round(defInt);
    const fsInt = eff < 250 ? 0 : P.forfaitSocial.normal;
    L.push(mkLevier("interessement", "Épargne salariale", "Intéressement placé sur PEE / PERECO", Xi, Xi * (1 - csg),
      { IS: -tIS * Xi * (1 + fsInt), IR: 0, social: Xi * (csg + fsInt) }, e.interessement,
      `${eurs(Xi)} d'intéressement pour le dirigeant (plafond individuel ${eurs(P.plafonds.interessementIndividuel * P.PASS)}, enveloppe globale limitée à 20 % des salaires). Placé sur le plan : exonéré d'IR, seule la CSG/CRDS de 9,7 % s'applique. Forfait social : ${fsInt ? "20 %" : "0 %"}.`,
      ["Accord d'intéressement déposé, formule aléatoire liée aux résultats.", "Tous les salariés en bénéficient selon la même règle de répartition.", "Sommes bloquées 5 ans (PEE) ou jusqu'à la retraite (PERECO), sauf cas de déblocage."],
      statutEp, noteEff));

    const Xp = Math.max(0, P.plafonds.abondementPEE * P.PASS - (e.abondementPEEActuel || 0));
    L.push(mkLevier("abondement_pee", "Épargne salariale", "Abondement PEE", Xp, Xp * (1 - csg),
      { IS: -tIS * Xp * (1 + fsAb), IR: 0, social: Xp * (csg + fsAb) }, e.pee && Xp <= 0,
      `Jusqu'à ${eurs(P.plafonds.abondementPEE * P.PASS)} par an (8 % du PASS), dans la limite de 3 fois votre versement (soit au moins ${eurs(Xp / 3)} à verser, par exemple depuis l'intéressement). Forfait social : ${fsAb ? "20 %" : "0 %"}.`,
      ["Règlement de PEE ouvert à tous les salariés.", "Sommes disponibles après 5 ans."],
      statutEp, noteEff));

    const Xr = Math.max(0, P.plafonds.abondementPERECO * P.PASS - (e.abondementPERECOActuel || 0));
    L.push(mkLevier("abondement_pereco", "Épargne salariale", "Abondement PERECO", Xr, Xr * (1 - csg),
      { IS: -tIS * Xr * (1 + fsAb), IR: 0, social: Xr * (csg + fsAb) }, e.pereco && Xr <= 0,
      `Jusqu'à ${eurs(P.plafonds.abondementPERECO * P.PASS)} par an (16 % du PASS), dans la limite de 3 fois votre versement. Forfait social : ${fsAb ? "20 %" : "0 %"}.`,
      ["PERECO ouvert à tous les salariés (souvent couplé au PEE).", "Épargne disponible à la retraite ou en cas de déblocage anticipé (dont fin de droits chômage)."],
      statutEp, noteEff));
  }

  // Coût marginal du canal de rémunération : on chiffre ce que coûterait le
  // même revenu net servi via le mix optimisé.
  const actifs = L.filter((l) => l.statut === "inclus" && l.net > 0);
  const Vtot = actifs.reduce((s, l) => s + l.net, 0);
  let m = z();
  if (Vtot > 0) {
    if (regime === "tns_ir") {
      // À l'IR : 1 € de charge déductible en moins de bénéfice = cotisations + IR économisés.
      const s0 = scenario(ctx, regime, 0, 0);
      const ctx2 = { ...ctx, E: ctx.E - Vtot };
      const s1 = scenario(ctx2, regime, 0, 0);
      const netPerdu = s0.net - s1.net;
      m = { IS: 0, IR: (s0.taxes.IR - s1.taxes.IR) / Vtot, social: (s0.taxes.social - s1.taxes.social) / Vtot };
      // Rapporté au net servi : 1 € net coûte (1 + taxes) € de bénéfice.
      const k = Vtot / Math.max(1, netPerdu);
      m = { IS: 0, IR: m.IR * k, social: m.social * k };
    } else {
      const V = Math.min(Vtot, cible * 0.9);
      const lo = optimiser(ctx, regime, cible - V).best || opt;
      m = { IS: (opt.taxes.IS - lo.taxes.IS) / V, IR: (opt.taxes.IR - lo.taxes.IR) / V, social: (opt.taxes.social - lo.taxes.social) / V };
      if (V < Vtot) { const r = V / Vtot; m = { IS: m.IS * r, IR: m.IR * r, social: m.social * r }; }
    }
  }
  for (const l of L) {
    const evite = { IS: m.IS * l.net, IR: m.IR * l.net, social: m.social * l.net };
    l.gain = diff(evite, l.taxesLevier);
    leviers.push(l);
  }

  // 4. Chômage du dirigeant et PER / PERECO
  const ch = d.chomage || {};
  const rniOpt = ctx.autres + abatt10(opt.r.netImposable || 0);
  const tmiFoyer = tmi(rniOpt, ctx.parts);
  const plafondPER = d.plafondPER > 0 ? d.plafondPER : P.plafondPERMinimum;
  const versement = Math.min(plafondPER, ch.capacite > 0 ? ch.capacite : plafondPER);
  const ecoIR = irFoyer(rniOpt, ctx.parts, ctx.couple) - irFoyer(Math.max(0, rniOpt - versement), ctx.parts, ctx.couple);
  let chomage = null;
  if (ch.are && ch.dateDebut) {
    const debut = new Date(ch.dateDebut);
    const duree = ch.dureeJours > 0 ? ch.dureeJours
      : (ch.age >= 55 ? P.dureeMaxARE.plus55 : ch.age >= 53 ? P.dureeMaxARE.de53a54 : P.dureeMaxARE.moins53);
    const fin = new Date(debut.getTime() + duree * 86400000);
    const today = d.aujourdhui ? new Date(d.aujourdhui) : new Date();
    const joursRestants = Math.round((fin - today) / 86400000);
    chomage = { debut, fin, duree, joursRestants };
    leviers.push({
      id: "chomage", categorie: "Chômage & PERECO", titre: "Fin de droits chômage : versements déductibles puis déblocage du PERECO",
      montant: versement, gain: { IS: 0, IR: ecoIR, social: 0 },
      statut: joursRestants > 0 ? "inclus" : "a_verifier",
      resume: joursRestants > 0
        ? `Vos droits à l'ARE expirent le ${fin.toLocaleDateString("fr-FR")} (dans ${joursRestants} jours). D'ici là : versez ${eurs(versement)} sur votre PERECO (déduits de votre revenu imposable, TMI ${Math.round(tmiFoyer * 100)} %), puis demandez le déblocage anticipé pour expiration des droits.`
        : `D'après les dates saisies, vos droits ont expiré le ${fin.toLocaleDateString("fr-FR")} : le déblocage anticipé reste possible pour l'épargne versée avant cette date.`,
      details: [["Fin de droits estimée", fin.toLocaleDateString("fr-FR")], ["Versement déductible", eurs(versement)], ["Économie d'IR", eurs(ecoIR)]],
      conditions: [
        "Versements à effectuer avant l'expiration des droits.",
        "Justificatif de France Travail attestant l'expiration des droits.",
        "Sortie pour accident de la vie : capital exonéré d'IR, prélèvements sociaux sur les seules plus-values (à confirmer auprès du gestionnaire du plan).",
        "Intéressement, participation et abondement placés sur le PERECO deviennent eux aussi disponibles.",
        "Vérifier auprès de France Travail l'effet de votre rémunération de dirigeant sur le montant de l'ARE.",
      ],
    });
  } else {
    leviers.push({
      id: "per", categorie: "Chômage & PERECO", titre: "Versements volontaires déductibles (PER / PERECO)",
      montant: versement, gain: { IS: 0, IR: ecoIR, social: 0 }, statut: "hors_total",
      resume: `Plafond épargne retraite disponible : ${eurs(plafondPER)}. Un versement de ${eurs(versement)} réduit votre IR de ${eurs(ecoIR)} cette année. Non compté dans le total : l'impôt est différé à la sortie, pas supprimé — sauf déblocage pour accident de la vie (dont fin de droits chômage).`,
      details: [["Plafond disponible", eurs(plafondPER)], ["TMI du foyer", `${Math.round(tmiFoyer * 100)} %`]],
      conditions: ["Sommes bloquées jusqu'à la retraite, hors cas de déblocage anticipé."],
    });
  }

  // 5. Forme sociale
  const formes = [];
  for (const [key, f] of Object.entries(FORMES)) {
    if (key === "sarl_min") continue;
    const ctxF = ctx; // même enveloppe économique (résultat avant rémunération du dirigeant et IS)
    const o = f.regime === "tns_ir" ? scenario(ctxF, "tns_ir", 0, 0) : optimiser(ctxF, f.regime, cible).best;
    formes.push({ key, label: f.label, court: f.court, total: o ? o.total : null, s: o, actuelle: FORMES[d.forme]?.regime === f.regime });
  }
  const valides = formes.filter((f) => f.total != null);
  const meilleure = valides.reduce((a, f) => (!a || f.total < a.total ? f : a), null);
  const totalOptActuel = opt.total;
  const gainForme = meilleure && !meilleure.actuelle ? Math.max(0, totalOptActuel - meilleure.total) : 0;
  if (meilleure) {
    const gf = gainForme > 0 ? diff(opt.taxes, meilleure.s.taxes) : z();
    leviers.push({
      id: "forme", categorie: "Forme sociale", titre: gainForme > 0 ? `Passer en ${meilleure.court}` : "Forme sociale actuelle",
      gain: gainForme > 0 ? gf : z(),
      statut: gainForme > 0 ? "inclus" : "deja_en_place",
      resume: gainForme > 0
        ? `À revenu net identique et mix optimisé dans chaque cas, ${meilleure.label} réduit les prélèvements annuels de ${eurs(gainForme)} par rapport à votre forme actuelle optimisée.`
        : "Votre forme actuelle, une fois le mix optimisé, est la plus économe parmi les formes comparées.",
      details: valides.map((f) => [f.label + (f.actuelle ? " (actuelle)" : ""), eurs(f.total)]),
      conditions: [
        "Coûts de transformation (juridique, comptable) non déduits.",
        "La trésorerie laissée en société à l'IS sera imposée lors d'une distribution future (sauf holding / réinvestissement).",
        "Protection sociale différente selon le statut (assimilé salarié vs TNS).",
      ],
    });
  }

  // Totaux
  const inclus = leviers.filter((l) => l.statut === "inclus");
  const total = inclus.reduce((t, l) => ({ IS: t.IS + l.gain.IS, IR: t.IR + l.gain.IR, social: t.social + l.gain.social }), z());

  return {
    ctx, actuel, opt, cible, courbe, leviers, formes, chomage,
    tmi: tmiFoyer, total, totalMontant: sum(total),
  };
}

function mkLevier(id, categorie, titre, montant, net, taxesLevier, dejaEnPlace, resume, conditions, statut = "inclus", note = null) {
  return {
    id, categorie, titre, montant, net: Math.max(0, net), taxesLevier,
    statut: dejaEnPlace ? "deja_en_place" : montant <= 0 ? "non_applicable" : statut,
    resume: note ? `${resume} ${note}` : resume, conditions, details: [["Montant annuel", eurs(montant)]],
  };
}

function diff(a, b) {
  return { IS: a.IS - b.IS, IR: a.IR - b.IR, social: a.social - b.social };
}
const eurs = (n) => `${Math.round(n || 0).toLocaleString("fr-FR")} €`;
const libRem = (regime) => (regime === "assimile" ? "un salaire brut de" : "une rémunération nette de");

export const totalGain = (g) => sum(g);
