// Moteur de calcul — Audit flash rémunération dirigeant.
// Fonctions pures, sans accès au DOM ni au réseau : tout se calcule dans le
// navigateur, rien n'est envoyé ni stocké. Testé par tests/engine.test.mjs.
//
// Convention : tous les montants sont annuels, en euros.
// Les gains sont des ESTIMATIONS (taux moyens, voir params.js) destinées à
// ouvrir la discussion, pas un calcul de paie ni un conseil personnalisé.

import { PARAMS as DEFAULT_PARAMS } from './params.js';

export const DISPOSITIFS = [
  { id: 'pee', nom: 'Plan d’épargne entreprise — abondement', famille: 'Épargne salariale' },
  { id: 'pereco', nom: 'PERECO — abondement', famille: 'Épargne salariale' },
  { id: 'interessement', nom: 'Intéressement', famille: 'Épargne salariale' },
  { id: 'participation', nom: 'Participation', famille: 'Épargne salariale' },
  { id: 'per', nom: 'PER individuel (ex-Madelin)', famille: 'Retraite' },
  { id: 'statut', nom: 'Statut social : TNS ou assimilé salarié', famille: 'Rémunération' },
  { id: 'mix', nom: 'Mix salaire / dividendes', famille: 'Rémunération' },
  { id: 'cca', nom: 'Rémunération du compte courant d’associé', famille: 'Rémunération' },
  { id: 'domicile', nom: 'Loyer du bureau à domicile', famille: 'Rémunération' },
];

// Tranches d'effectif proposées dans le formulaire → effectif retenu pour les seuils.
export const EFFECTIFS = {
  '0': 0, '1-10': 5, '11-49': 25, '50-249': 100, '250+': 300,
};

const round = (x) => Math.round(x);

// ---------------------------------------------------------------------------
// Briques fiscales et sociales
// ---------------------------------------------------------------------------

/** IR du foyer au barème progressif (quotient familial, sans plafonnement). */
export function impotRevenu(revenuImposable, parts, P = DEFAULT_PARAMS) {
  const r = Math.max(0, revenuImposable) / parts;
  let impot = 0;
  let bas = 0;
  for (const t of P.baremeIR) {
    if (r > bas) impot += (Math.min(r, t.jusqua) - bas) * t.taux;
    bas = t.jusqua;
  }
  return impot * parts;
}

/** Tranche marginale d'imposition du foyer. */
export function tmi(revenuImposable, parts, P = DEFAULT_PARAMS) {
  const r = Math.max(0, revenuImposable) / parts;
  for (const t of P.baremeIR) {
    if (r <= t.jusqua) return t.taux;
  }
  return P.baremeIR[P.baremeIR.length - 1].taux;
}

/** IS dû sur un bénéfice (taux réduit PME supposé applicable). */
export function impotSocietes(benefice, P = DEFAULT_PARAMS) {
  const b = Math.max(0, benefice);
  const reduit = Math.min(b, P.is.seuilReduit);
  return reduit * P.is.tauxReduit + (b - reduit) * P.is.tauxNormal;
}

function abattement10(montant, P) {
  if (montant <= 0) return 0;
  const a = P.abattement10;
  return Math.min(Math.max(montant * a.taux, a.min), a.max, montant);
}

/** Statut social du dirigeant selon la forme juridique. */
export function statutDe(forme) {
  return forme === 'sas' ? 'assimile' : 'tns';
}

/**
 * Modèle de rémunération pour un statut : à partir du montant saisi
 * (brut pour un assimilé salarié, rémunération nette pour un TNS), renvoie
 * coût entreprise, net avant IR et revenu imposable (après abattement 10 %).
 */
export function modeleRemuneration(statut, montant, P = DEFAULT_PARAMS, { abattement = true } = {}) {
  const m = Math.max(0, montant);
  if (statut === 'assimile') {
    const a = P.assimileSalarie;
    const net = m * (1 - a.tauxSalarial);
    const imposableBrut = m * (1 - a.tauxSalarial + a.csgNonDeductible);
    return {
      cout: m * (1 + a.tauxPatronal),
      net,
      imposable: imposableBrut - (abattement ? abattement10(imposableBrut, P) : 0),
    };
  }
  return {
    cout: m * (1 + P.tns.tauxCotisations),
    net: m,
    imposable: m - (abattement ? abattement10(m, P) : 0),
  };
}

// ---------------------------------------------------------------------------
// Situation actuelle
// ---------------------------------------------------------------------------

/** Normalise et complète la saisie du formulaire. */
export function normaliserSaisie(raw) {
  const num = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const forme = ['sas', 'sarl', 'ei'].includes(raw.forme) ? raw.forme : 'sas';
  const effectifTranche = raw.effectif in EFFECTIFS ? raw.effectif : null;
  const dispositifs = {};
  for (const d of ['pee', 'pereco', 'interessement', 'participation', 'per']) {
    const v = raw.dispositifs?.[d];
    dispositifs[d] = ['oui', 'non', 'nsp'].includes(v) ? v : 'nsp';
  }
  return {
    forme,
    statut: statutDe(forme),
    regime: forme === 'ei' ? 'IR' : 'IS',
    resultatFiscal: num(raw.resultatFiscal),
    remuneration: forme === 'ei' ? 0 : (num(raw.remuneration) ?? 0),
    dividendes: forme === 'ei' ? 0 : (num(raw.dividendes) ?? 0),
    capitalCCA: num(raw.capitalCCA),
    effectifTranche,
    effectif: effectifTranche === null ? null : EFFECTIFS[effectifTranche],
    masseSalariale: num(raw.masseSalariale),
    parts: num(raw.parts) || 1,
    autresRevenus: num(raw.autresRevenus) ?? 0,
    dispositifs,
    cca: ['non', 'oui', 'remunere'].includes(raw.cca) ? raw.cca : 'non',
    ccaMontant: num(raw.ccaMontant),
    domicile: ['non', 'sans_loyer', 'avec_loyer'].includes(raw.domicile) ? raw.domicile : 'non',
    secteur: raw.secteur || '',
    exercice: raw.exercice === 'clos' ? 'clos' : 'en_cours',
  };
}

/** Revenu net du dividende pour le dirigeant (PFU, règle des 10 % en SARL/EURL TNS). */
export function netDividendes(montant, s, P = DEFAULT_PARAMS) {
  const d = Math.max(0, montant);
  if (d === 0) return 0;
  if (s.forme !== 'sarl') return d * (1 - P.pfu.ir - P.pfu.ps);
  // Capital + CCA inconnu → hypothèse prudente : tout l'excédent est soumis.
  const seuil = P.seuilDividendesTNS * Math.max(0, s.capitalCCA ?? 0);
  const soumis = Math.max(0, d - seuil);
  const exonere = d - soumis;
  return d - d * P.pfu.ir - exonere * P.pfu.ps - soumis * P.tns.tauxSurDividendes;
}

/**
 * Revenu disponible du dirigeant après IR pour une rémunération donnée,
 * IR calculé sur le foyer entier (autres revenus inclus) : seules les
 * DIFFÉRENCES entre deux appels ont un sens.
 */
function disponible(s, statut, montantRem, deductionIR = 0, P = DEFAULT_PARAMS) {
  if (s.forme === 'ei') {
    // EI à l'IR : le bénéfice est le revenu ; cotisations supposées déjà déduites.
    const base = Math.max(0, s.resultatFiscal ?? 0);
    const ir = impotRevenu(base + s.autresRevenus - deductionIR, s.parts, P);
    return base - ir;
  }
  const m = modeleRemuneration(statut, montantRem, P);
  const ir = impotRevenu(m.imposable + s.autresRevenus - deductionIR, s.parts, P);
  return m.net - ir;
}

/** Revenu imposable du foyer au barème (hors dividendes au PFU). */
export function revenuImposableFoyer(s, P = DEFAULT_PARAMS) {
  if (s.forme === 'ei') return Math.max(0, s.resultatFiscal ?? 0) + s.autresRevenus;
  return modeleRemuneration(s.statut, s.remuneration, P).imposable + s.autresRevenus;
}

/**
 * Coût entreprise d'une hausse de rémunération procurant `netCible` de plus
 * au dirigeant APRÈS IR (recherche par dichotomie sur le barème réel).
 * Pour une EI à l'IR, on raisonne sur le bénéfice : coût = cotisations + bénéfice.
 */
export function coutEquivalentRemuneration(s, netCible, P = DEFAULT_PARAMS) {
  if (netCible <= 0) return 0;
  const statut = s.statut;
  const montantBase = s.forme === 'ei' ? Math.max(0, s.resultatFiscal ?? 0) : s.remuneration;
  const sEq = s.forme === 'ei' ? { ...s, forme: 'sarl' } : s; // EI ≈ TNS au barème, sans abattement
  const opt = { abattement: s.forme !== 'ei' };
  const dispo = (m) => {
    const mod = modeleRemuneration(statut, m, P, opt);
    return mod.net - impotRevenu(mod.imposable + sEq.autresRevenus, sEq.parts, P);
  };
  const base = dispo(montantBase);
  let lo = 0;
  let hi = netCible * 20 + 1000;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (dispo(montantBase + mid) - base < netCible) lo = mid; else hi = mid;
  }
  const delta = (lo + hi) / 2;
  return modeleRemuneration(statut, montantBase + delta, P, opt).cout
    - modeleRemuneration(statut, montantBase, P, opt).cout;
}

// ---------------------------------------------------------------------------
// Évaluation de chaque dispositif
// ---------------------------------------------------------------------------

// Statuts : 'actif' (vert), 'inactif' (rouge, gain chiffré), 'inconnu' (gris).
// Priorités : 'urgent' | 'recommande' | 'optionnel'.

function priorite(gain, { obligatoire = false, structurel = false, echeance = false } = {}) {
  if (obligatoire) return 'urgent';
  if (structurel) return 'optionnel';
  if (gain >= 5000 || (echeance && gain > 0)) return 'urgent';
  if (gain >= 1000) return 'recommande';
  return 'optionnel';
}

/**
 * Gain d'un versement d'épargne salariale `montant` (coût brut entreprise hors
 * forfait social) au profit du dirigeant, comparé à une hausse de rémunération
 * lui laissant le même net après impôt. Hypothèse : sommes placées sur le
 * PEE/PERECO (exonérées d'IR, bloquées).
 */
export function gainEpargneSalariale(s, montant, dispositif, P = DEFAULT_PARAMS) {
  const fs = P.forfaitSocial(dispositif, s.effectif ?? 0);
  const netDirigeant = montant * (1 - P.csgCrdsEpargneSalariale);
  const coutDispositif = montant * (1 + fs);
  const coutRemuneration = coutEquivalentRemuneration(s, netDirigeant, P);
  return {
    montant: round(montant),
    netDirigeant: round(netDirigeant),
    coutDispositif: round(coutDispositif),
    coutRemuneration: round(coutRemuneration),
    forfaitSocial: fs,
    gain: round(Math.max(0, coutRemuneration - coutDispositif)),
  };
}

function eligibiliteEpargneSalariale(s, P) {
  if (s.effectif === null) return { ok: false, raison: "Effectif non renseigné." };
  if (s.effectif === 0) {
    return { ok: false, raison: "Sans salarié, l'éligibilité du dirigeant seul est à vérifier (en pratique au moins un salarié est requis)." };
  }
  if (s.effectif > P.effectifMaxDirigeantEligible) {
    return { ok: false, raison: 'Au-delà de 250 salariés, le dirigeant non salarié ne peut pas en bénéficier.' };
  }
  return { ok: true };
}

function evalAbondement(s, id, P) {
  const taux = id === 'pee' ? P.abondementPEE : P.abondementPERECO;
  const plafond = taux * P.pass;
  const nom = id === 'pee' ? 'Plan d’épargne entreprise' : 'PERECO';
  const etat = s.dispositifs[id];
  const elig = eligibiliteEpargneSalariale(s, P);
  const calc = elig.ok ? gainEpargneSalariale(s, plafond, id, P) : null;
  const base = {
    id,
    plafond: round(plafond),
    regle: `Abondement employeur jusqu'à ${fmt(plafond)} / an et par bénéficiaire (${taux * 100} % du PASS), dans la limite de 3 fois le versement personnel.`,
    calc,
  };
  if (etat === 'oui') {
    return { ...base, statut: 'actif', gain: 0, detail: `${nom} en place : vérifier que l'abondement atteint le plafond de ${fmt(plafond)}.` };
  }
  if (!elig.ok) return { ...base, statut: 'inconnu', gain: 0, detail: elig.raison };
  if (etat === 'nsp') {
    return { ...base, statut: 'inconnu', gain: 0, potentiel: calc.gain, detail: `À confirmer. S'il n'existe pas : jusqu'à ${fmt(calc.gain)} d'économie par an.` };
  }
  return {
    ...base,
    statut: 'inactif',
    gain: calc.gain,
    priorite: priorite(calc.gain),
    detail: `Abonder ${fmt(plafond)} coûte ${fmt(calc.coutDispositif)} à l'entreprise. Pour vous laisser le même net (${fmt(calc.netDirigeant)}) en salaire, il faudrait ${fmt(calc.coutRemuneration)}.`,
    action: `Mettre en place un ${nom} avec abondement maximal (${fmt(plafond)}) — suppose un versement personnel d'au moins ${fmt(plafond / 3)}.`,
  };
}

function evalInteressement(s, P) {
  const etat = s.dispositifs.interessement;
  const elig = eligibiliteEpargneSalariale(s, P);
  const base = {
    id: 'interessement',
    regle: `Enveloppe ≤ 20 % de la masse salariale (rémunération du dirigeant incluse), ≤ ${fmt(P.interessement.plafondIndividuel * P.pass)} par bénéficiaire (75 % du PASS). Déductible de l'IS, sans cotisations sociales.`,
  };
  if (etat === 'oui') return { ...base, statut: 'actif', gain: 0, detail: 'Accord en place : vérifier la formule et la part du dirigeant.' };
  if (!elig.ok) return { ...base, statut: 'inconnu', gain: 0, detail: elig.raison };
  if (s.masseSalariale === null) {
    return { ...base, statut: 'inconnu', gain: 0, detail: 'Masse salariale non renseignée : impossible de chiffrer l’enveloppe.' };
  }
  const rf = s.resultatFiscal ?? 0;
  if (rf <= 0) {
    return { ...base, statut: 'inconnu', gain: 0, detail: 'Résultat nul ou négatif : pas d’enveloppe d’intéressement réaliste cette année.' };
  }
  const remDir = s.forme === 'ei' ? rf : s.remuneration;
  const masseTotale = s.masseSalariale + remDir;
  const enveloppe = Math.min(P.interessement.plafondGlobal * masseTotale, P.interessement.partResultatMax * rf);
  const partDir = Math.min(enveloppe * (masseTotale > 0 ? remDir / masseTotale : 0), P.interessement.plafondIndividuel * P.pass);
  const calc = gainEpargneSalariale(s, partDir, 'interessement', P);
  const partSalaries = enveloppe - partDir;
  if (etat === 'nsp') {
    return { ...base, statut: 'inconnu', gain: 0, potentiel: calc.gain, detail: `À confirmer. S'il n'existe pas : jusqu'à ${fmt(calc.gain)} d'économie par an.` };
  }
  const echeance = s.exercice === 'en_cours';
  return {
    ...base,
    statut: 'inactif',
    gain: calc.gain,
    calc,
    enveloppe: round(enveloppe),
    partSalaries: round(partSalaries),
    priorite: priorite(calc.gain, { echeance }),
    detail: `Enveloppe estimée ${fmt(enveloppe)}, répartie au prorata des rémunérations : ${fmt(partDir)} pour vous, ${fmt(partSalaries)} pour les salariés (coût non déduit du gain).`
      + (echeance ? ' Un accord doit être conclu avant la moitié de l’exercice pour s’appliquer à celui-ci.' : ''),
    action: `Signer un accord d'intéressement${echeance ? ' avant la mi-exercice' : ''} — enveloppe cible ${fmt(enveloppe)}.`,
  };
}

function evalParticipation(s, P) {
  const etat = s.dispositifs.participation;
  const base = {
    id: 'participation',
    regle: `Obligatoire à partir de ${P.participation.seuilObligatoire} salariés ; facultative en dessous (formule dérogatoire possible).`,
  };
  if (etat === 'oui') return { ...base, statut: 'actif', gain: 0, detail: 'Accord en place.' };
  if (s.effectif === null) return { ...base, statut: 'inconnu', gain: 0, detail: 'Effectif non renseigné.' };
  if (s.effectif >= P.participation.seuilObligatoire && etat === 'non') {
    return {
      ...base,
      statut: 'inactif',
      gain: 0,
      priorite: 'urgent',
      obligation: true,
      detail: 'Au-delà de 50 salariés (5 années civiles consécutives), la participation est obligatoire. Risque de mise en conformité.',
      action: 'Vérifier l’obligation de participation et régulariser.',
    };
  }
  return {
    ...base,
    statut: 'inconnu',
    gain: 0,
    detail: 'Chiffrage impossible sans capitaux propres ni valeur ajoutée (formule légale). À étudier en mission.',
  };
}

/** Plafond de déduction PER individuel pour le dirigeant. */
export function plafondPER(s, P = DEFAULT_PARAMS) {
  if (s.statut === 'assimile') {
    const c = P.per.salarie;
    const revenus = modeleRemuneration('assimile', s.remuneration, P).imposable;
    return Math.min(Math.max(c.taux * revenus, c.plancherPASS * P.passN1), c.taux * c.plafondPASS * P.passN1);
  }
  const c = P.per.tns;
  const benefice = s.forme === 'ei' ? Math.max(0, s.resultatFiscal ?? 0) : s.remuneration;
  const plafonne = Math.min(benefice, c.plafondPASS * P.pass);
  const plafond = c.taux * plafonne + c.tauxSupp * Math.max(0, plafonne - P.pass);
  return Math.max(plafond, c.plancherPASS * P.pass);
}

function evalPER(s, P) {
  const etat = s.dispositifs.per;
  const plafond = plafondPER(s, P);
  const baseIR = revenuImposableFoyer(s, P);
  const economie = impotRevenu(baseIR, s.parts, P) - impotRevenu(baseIR - plafond, s.parts, P);
  const t = tmi(baseIR, s.parts, P);
  const base = {
    id: 'per',
    plafond: round(plafond),
    regle: s.statut === 'assimile'
      ? '10 % des revenus professionnels N-1 (plafond 8 PASS N-1), déductible du revenu imposable.'
      : '10 % du bénéfice (≤ 8 PASS) + 15 % entre 1 et 8 PASS, déductible du revenu imposable.',
  };
  if (etat === 'oui') return { ...base, statut: 'actif', gain: 0, detail: `En place : vérifier que le plafond de ${fmt(plafond)} est utilisé (et les plafonds non utilisés des 3 années précédentes).` };
  if (t === 0) return { ...base, statut: 'inconnu', gain: 0, detail: 'Foyer non imposable : la déduction n’apporte rien.' };
  if (etat === 'nsp') {
    return { ...base, statut: 'inconnu', gain: 0, potentiel: round(economie), detail: `À confirmer. S'il n'existe pas : jusqu'à ${fmt(economie)} d'IR économisé par an.` };
  }
  return {
    ...base,
    statut: 'inactif',
    gain: round(economie),
    priorite: priorite(economie),
    detail: `Verser ${fmt(plafond)} réduit l'IR du foyer de ${fmt(economie)} (TMI ${Math.round(t * 100)} %). Économie à l'entrée ; la sortie est imposée.`,
    action: `Ouvrir un PER individuel et verser ${fmt(plafond)} avant le 31 décembre.`,
  };
}

/** Compare le statut actuel au statut alternatif à budget entreprise constant. */
function evalStatut(s, P) {
  const base = { id: 'statut', regle: 'À coût entreprise identique, comparaison du revenu disponible après IR en assimilé salarié (SAS) et en TNS (SARL, gérant majoritaire).' };
  if (s.forme === 'ei') return { ...base, statut: 'inconnu', gain: 0, detail: 'Non évalué pour une entreprise à l’IR (changement de régime hors V1).' };
  if (s.remuneration <= 0) return { ...base, statut: 'inconnu', gain: 0, detail: 'Pas de rémunération saisie.' };
  const budget = modeleRemuneration(s.statut, s.remuneration, P).cout;
  const autre = s.statut === 'assimile' ? 'tns' : 'assimile';
  const montantAutre = autre === 'assimile' ? budget / (1 + P.assimileSalarie.tauxPatronal) : budget / (1 + P.tns.tauxCotisations);
  const sAutre = { ...s, statut: autre, forme: autre === 'assimile' ? 'sas' : 'sarl' };
  const delta = disponible(sAutre, autre, montantAutre, 0, P) - disponible(s, s.statut, s.remuneration, 0, P);
  if (delta <= 0) {
    return { ...base, statut: 'actif', gain: 0, delta: round(delta), detail: s.statut === 'tns' ? 'Le statut TNS est déjà le moins chargé à budget égal.' : 'Statut actuel cohérent.' };
  }
  return {
    ...base,
    statut: 'inactif',
    gain: round(delta),
    structurel: true,
    priorite: 'optionnel',
    detail: `À budget égal (${fmt(budget)}), le statut TNS laisserait ${fmt(delta)} de plus par an, au prix d'une protection sociale plus faible (retraite, prévoyance) et d'un changement de forme juridique.`,
    action: 'Étudier le passage en SARL avec gérance majoritaire (impact protection sociale à arbitrer).',
  };
}

/**
 * Optimise la répartition salaire / dividendes (sociétés à l'IS) à bénéfice
 * mis en réserve constant. Rémunération conservée ≥ plancher (1 PASS par défaut).
 */
export function optimiserMix(s, P = DEFAULT_PARAMS) {
  const rf = s.resultatFiscal ?? 0;
  const cout0 = modeleRemuneration(s.statut, s.remuneration, P).cout;
  const P0 = rf + cout0;                 // bénéfice avant rémunération du dirigeant
  const reserve = rf - impotSocietes(rf, P) - s.dividendes; // constante entre scénarios
  const scenario = (rem) => {
    const benef = P0 - modeleRemuneration(s.statut, rem, P).cout;
    if (benef < 0) return null;
    const div = benef - impotSocietes(benef, P) - reserve;
    if (div < -0.5) return null;
    const d = Math.max(0, div);
    return { remuneration: rem, dividendes: d, total: disponible(s, s.statut, rem, 0, P) + netDividendes(d, s, P) };
  };
  const actuel = scenario(s.remuneration) ?? { remuneration: s.remuneration, dividendes: s.dividendes, total: disponible(s, s.statut, s.remuneration, 0, P) + netDividendes(s.dividendes, s, P) };
  const plancher = Math.min(s.remuneration, P.remunerationPlancherPASS * P.pass);
  let meilleur = actuel;
  for (let rem = plancher; rem <= s.remuneration + P0; rem += P.pasRecherche) {
    const sc = scenario(rem);
    if (!sc) { if (rem > s.remuneration) break; else continue; }
    if (sc.total > meilleur.total) meilleur = sc;
  }
  return { actuel, optimal: meilleur, gain: Math.max(0, meilleur.total - actuel.total), plancher };
}

function evalMix(s, P) {
  const base = { id: 'mix', regle: `Salaire (cotisations + IR au barème) contre dividendes (IS puis PFU ${((P.pfu.ir + P.pfu.ps) * 100).toFixed(1).replace('.', ',')} %), rémunération conservée ≥ ${P.remunerationPlancherPASS} PASS.` };
  if (s.forme === 'ei') return { ...base, statut: 'inconnu', gain: 0, detail: 'Non applicable : entreprise à l’IR, pas de dividendes.' };
  if (s.resultatFiscal === null) return { ...base, statut: 'inconnu', gain: 0, detail: 'Résultat fiscal non renseigné.' };
  const r = optimiserMix(s, P);
  const res = { ...base, calc: r };
  if (r.gain < 500) {
    return { ...res, statut: 'actif', gain: 0, detail: 'Répartition actuelle proche de l’optimum calculé.' };
  }
  const sens = r.optimal.remuneration < s.remuneration ? 'baisser' : 'augmenter';
  const unite = s.statut === 'assimile' ? 'brut' : 'net';
  return {
    ...res,
    statut: 'inactif',
    gain: round(r.gain),
    priorite: priorite(r.gain),
    detail: `Rémunération optimale estimée : ${fmt(r.optimal.remuneration)} ${unite} (actuellement ${fmt(s.remuneration)}) et ${fmt(r.optimal.dividendes)} de dividendes, à mise en réserve inchangée.`
      + (s.forme === 'sarl' && s.capitalCCA === null ? ' Capital + comptes courants non renseignés : dividendes supposés intégralement soumis aux cotisations TNS (hypothèse prudente).' : '')
      + (s.statut === 'assimile' && sens === 'baisser' ? ' Les dividendes n’ouvrent aucun droit retraite.' : ''),
    action: `${sens === 'baisser' ? 'Réduire' : 'Augmenter'} la rémunération à ~${fmt(r.optimal.remuneration)} ${unite} et ajuster les dividendes.`,
  };
}

/**
 * Comparaison d'un flux versé par la société (intérêts, loyer), déductible de
 * l'IS, avec la même somme laissée dans la société puis distribuée en dividendes.
 */
function versusDividendes(s, montant, P) {
  const rf = Math.max(0, s.resultatFiscal ?? 0);
  const isEvite = impotSocietes(rf, P) - impotSocietes(rf - montant, P);
  return { isEvite, netDividende: netDividendes(montant - isEvite, s, P) };
}

function evalCCA(s, P) {
  const taux = P.tauxInteretsCCA;
  const tauxLib = `${(taux * 100).toFixed(2).replace('.', ',')} %`;
  const base = {
    id: 'cca',
    regle: `Intérêts déductibles de l'IS jusqu'au taux maximal légal (${tauxLib}), si le capital est entièrement libéré. Imposés au PFU chez l'associé, sans cotisations sociales.`,
  };
  if (s.forme === 'ei' || s.cca === 'non') return { ...base, masquer: true };
  if (s.cca === 'remunere') return { ...base, statut: 'actif', gain: 0, detail: `Compte courant déjà rémunéré : vérifier que le taux appliqué atteint ${tauxLib} sans le dépasser.` };
  if (!s.ccaMontant || s.ccaMontant <= 0) return { ...base, statut: 'inconnu', gain: 0, detail: 'Montant du compte courant non renseigné.' };
  if ((s.resultatFiscal ?? 0) <= 0) return { ...base, statut: 'inconnu', gain: 0, detail: 'Résultat nul ou négatif : les intérêts ne réduiraient pas d’IS cette année.' };
  const interets = s.ccaMontant * taux;
  const { isEvite, netDividende } = versusDividendes(s, interets, P);
  const netInterets = interets * (1 - P.pfu.ir - P.pfu.ps);
  const gain = Math.max(0, netInterets - netDividende);
  return {
    ...base,
    statut: 'inactif',
    gain: round(gain),
    priorite: priorite(gain),
    detail: `${fmt(interets)} d'intérêts par an (${fmt(s.ccaMontant)} × ${tauxLib}) : ${fmt(isEvite)} d'IS en moins pour la société et ${fmt(netInterets)} nets pour vous, contre ${fmt(netDividende)} si la même somme sortait en dividendes.`,
    action: `Signer une convention de compte courant et le rémunérer à ${tauxLib} (≈ ${fmt(interets)} d'intérêts par an).`,
  };
}

function evalDomicile(s, P) {
  const c = P.loyerDomicile;
  const loyer = c.loyerAnnuelHypothese;
  const base = {
    id: 'domicile',
    regle: 'Loyer au prix du marché, bail écrit, pièce réservée à l’usage professionnel. Déductible de l’IS ; revenus fonciers chez vous (micro-foncier : abattement de 30 %).',
  };
  if (s.forme === 'ei' || s.domicile === 'non') return { ...base, masquer: true };
  if (s.domicile === 'avec_loyer') return { ...base, statut: 'actif', gain: 0, detail: 'Loyer déjà facturé : vérifier bail, montant de marché et déclaration en revenus fonciers.' };
  const baseIR = revenuImposableFoyer(s, P);
  const imposable = loyer * (1 - c.abattementMicroFoncier);
  const irLoyer = impotRevenu(baseIR + imposable, s.parts, P) - impotRevenu(baseIR, s.parts, P);
  const netLoyer = loyer - irLoyer - imposable * c.psRevenusFonciers;
  const { netDividende } = versusDividendes(s, loyer, P);
  const gain = Math.max(0, netLoyer - netDividende);
  return {
    ...base,
    statut: 'inactif',
    gain: round(gain),
    priorite: priorite(gain),
    detail: `Sur une base de ${fmt(loyer / 12)}/mois (à ajuster) : ${fmt(netLoyer)} nets pour vous, contre ${fmt(netDividende)} en dividendes. Attention : la partie louée perd l’exonération de plus-value de la résidence principale.`,
    action: `Établir un bail et facturer un loyer de marché pour le bureau (base ${fmt(loyer / 12)}/mois).`,
  };
}

// ---------------------------------------------------------------------------
// Audit complet
// ---------------------------------------------------------------------------

export function auditer(raw, P = DEFAULT_PARAMS) {
  const s = normaliserSaisie(raw);
  const lignes = [
    evalAbondement(s, 'pee', P),
    evalAbondement(s, 'pereco', P),
    evalInteressement(s, P),
    evalParticipation(s, P),
    evalPER(s, P),
    evalStatut(s, P),
    evalMix(s, P),
    evalCCA(s, P),
    evalDomicile(s, P),
  ].filter((l) => !l.masquer).map((l) => ({ ...DISPOSITIFS.find((d) => d.id === l.id), ...l }));

  // Statut social et mix salaire/dividendes réorganisent la même enveloppe :
  // on ne retient que le plus élevé des deux dans le total (pas de double compte).
  const parId = Object.fromEntries(lignes.map((l) => [l.id, l]));
  const structurels = ['statut', 'mix'].map((id) => parId[id]).filter((l) => l.statut === 'inactif');
  const retenuStructurel = structurels.sort((a, b) => b.gain - a.gain)[0];
  for (const l of lignes) {
    l.inclusTotal = l.statut === 'inactif' && l.gain > 0
      && (!['statut', 'mix'].includes(l.id) || l === retenuStructurel);
  }
  const total = lignes.filter((l) => l.inclusTotal).reduce((acc, l) => acc + l.gain, 0);
  const potentielNonEvalue = lignes.reduce((acc, l) => acc + (l.potentiel || 0), 0);

  // Revenu disponible actuel du dirigeant (après IR et prélèvements).
  // L'IR des autres revenus du foyer est rajouté : seul l'IR marginal dû aux
  // revenus du dirigeant est imputé.
  const revenuActuel = disponible(s, s.statut, s.remuneration, 0, P)
    + impotRevenu(s.autresRevenus, s.parts, P)
    + netDividendes(s.dividendes, s, P);

  const recommandations = lignes
    .filter((l) => l.inclusTotal || l.obligation)
    // Obligations d'abord, puis leviers directs par gain, puis changements de
    // statut (structurels : forme juridique, protection sociale) en dernier.
    .sort((a, b) => (b.obligation ? 1 : 0) - (a.obligation ? 1 : 0)
      || (a.structurel ? 1 : 0) - (b.structurel ? 1 : 0)
      || b.gain - a.gain)
    .slice(0, 3);

  const coutMission = P.offre.prixHT;
  return {
    saisie: s,
    lignes,
    total: round(total),
    potentielNonEvalue: round(potentielNonEvalue),
    revenuActuel: round(revenuActuel),
    pourcentage: revenuActuel > 0 ? total / revenuActuel : null,
    tmi: tmi(revenuImposableFoyer(s, P), s.parts, P),
    recommandations,
    multipleMission: total > 0 ? total / coutMission : 0,
    offre: P.offre,
    versionParametres: P.versionParametres,
  };
}

// ---------------------------------------------------------------------------
// Formatage
// ---------------------------------------------------------------------------

export function fmt(n) {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(n || 0)).replace(/ /g, ' ') + ' €';
}
