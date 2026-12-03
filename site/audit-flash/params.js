// Paramètres légaux et hypothèses de calcul — Audit flash rémunération dirigeant.
// =============================================================================
// SEUL fichier à mettre à jour chaque année (PASS, barème IR, plafonds, taux).
// Chaque valeur indique sa source et son statut :
//   [VÉRIFIÉ]   recoupé sur plusieurs sources publiques (déc. 2026)
//   [À VÉRIFIER] sources divergentes ou texte officiel non consulté
//   [HYPOTHÈSE] taux moyen simplifié retenu pour l'estimation (pas une règle légale)
// Le moteur (engine.js) ne contient aucun chiffre légal en dur : tout vient d'ici.

export const PARAMS = {
  annee: 2026,
  versionParametres: '2026-12-02',

  // --- Plafond de la Sécurité sociale -------------------------------------
  pass: 48060,          // [VÉRIFIÉ] PASS 2026 (arrêté, +2 % vs 2025)
  passN1: 47100,        // [VÉRIFIÉ] PASS 2025 — sert au plafond PER salarié 2026

  // --- Impôt sur le revenu (barème 2026, revenus 2025) --------------------
  // [VÉRIFIÉ] loi n° 2026-103 du 19/02/2026, revalorisation +0,9 %
  baremeIR: [
    { jusqua: 11600, taux: 0 },
    { jusqua: 29579, taux: 0.11 },
    { jusqua: 84577, taux: 0.30 },
    { jusqua: 181917, taux: 0.41 },
    { jusqua: Infinity, taux: 0.45 },
  ],
  abattement10: { taux: 0.10, min: 509, max: 14555 }, // [VÉRIFIÉ] BOFiP, revenus 2025
  // Plafonnement du quotient familial non modélisé (simplification signalée à l'écran).

  // --- Impôt sur les sociétés ---------------------------------------------
  // [VÉRIFIÉ] taux réduit maintenu à 42 500 € (relèvement à 100 000 € non retenu dans la LF 2026)
  is: { tauxReduit: 0.15, seuilReduit: 42500, tauxNormal: 0.25 },

  // --- Revenus du capital -------------------------------------------------
  // [VÉRIFIÉ] LFSS 2026 : prélèvements sociaux 17,2 % → 18,6 % ; PFU 30 % → 31,4 %
  pfu: { ir: 0.128, ps: 0.186 },
  // SARL/EURL à l'IS, gérant majoritaire TNS : dividendes au-delà de 10 % du
  // (capital + primes d'émission + comptes courants) soumis aux cotisations TNS.
  seuilDividendesTNS: 0.10,

  // --- Cotisations sociales du dirigeant [HYPOTHÈSE] -----------------------
  // Taux moyens simplifiés. Ils varient selon le niveau de rémunération, la
  // convention collective, la caisse de retraite et la réforme de l'assiette TNS.
  assimileSalarie: {           // Président de SAS/SASU (pas de cotisation chômage)
    tauxPatronal: 0.42,        // en % du brut
    tauxSalarial: 0.22,        // en % du brut (CSG/CRDS incluses)
    csgNonDeductible: 0.0285,  // 2,9 % × 98,25 % du brut, réintégré au net imposable
  },
  tns: {                       // Gérant majoritaire SARL/EURL, entrepreneur individuel
    tauxCotisations: 0.45,     // en % de la rémunération nette (avant IR)
    tauxSurDividendes: 0.40,   // cotisations sur la part des dividendes > seuil de 10 %
  },

  // --- Épargne salariale (Code du travail) --------------------------------
  // Plafonds exprimés en % du PASS de l'année → recalculés automatiquement.
  // NB : le brief initial citait 3 290 € (PEE, = 8 % du PASS 2022) et 7 419 €
  // (PERECO, = 16 % du PASS 2024). Montants 2026 : 3 844,80 € et 7 689,60 €.
  abondementPEE: 0.08,          // [VÉRIFIÉ] 8 % PASS par bénéficiaire (≤ 300 % du versement)
  abondementPERECO: 0.16,       // [VÉRIFIÉ] 16 % PASS par bénéficiaire (≤ 300 % du versement)
  interessement: {
    plafondIndividuel: 0.75,    // [VÉRIFIÉ] 75 % PASS par bénéficiaire
    plafondGlobal: 0.20,        // [VÉRIFIÉ] 20 % de la masse salariale brute (+ rémunération dirigeant)
    partResultatMax: 0.30,      // [HYPOTHÈSE] enveloppe réaliste : ≤ 30 % du résultat fiscal
  },
  participation: { seuilObligatoire: 50 },
  csgCrdsEpargneSalariale: 0.097, // CSG/CRDS sur revenus d'activité (à la charge du bénéficiaire)
  // Forfait social [À VÉRIFIER] : régime loi PACTE ci-dessous ; l'annexe 4 du
  // PLFSS 2026 évoquait une remise en cause des exonérations, sans confirmation
  // du texte définitif trouvée. À valider sur urssaf.fr avant diffusion.
  forfaitSocial(dispositif, effectif) {
    if (dispositif === 'interessement') return effectif < 250 ? 0 : 0.20;
    // participation, abondement PEE / PERECO
    return effectif < 50 ? 0 : 0.20;
  },
  // Dirigeant éligible à l'épargne salariale : entreprise de 1 à 250 salariés.
  // [À VÉRIFIER] Au moins un salarié en plus du dirigeant (pratique courante,
  // pas de texte officiel consulté) → statut « inconnu » si 0 salarié.
  effectifMaxDirigeantEligible: 250,

  // --- Plan d'épargne retraite individuel ---------------------------------
  per: {
    // [VÉRIFIÉ] Salarié / assimilé : 10 % des revenus pro N-1 nets, plafond 8 PASS N-1, plancher 10 % PASS N-1
    salarie: { taux: 0.10, plafondPASS: 8, plancherPASS: 0.10 },
    // [VÉRIFIÉ] TNS (art. 154 bis) : 10 % du bénéfice ≤ 8 PASS + 15 % entre 1 et 8 PASS ; plancher 10 % PASS
    tns: { taux: 0.10, plafondPASS: 8, tauxSupp: 0.15, plancherPASS: 0.10 },
  },

  // --- Compte courant d'associé -------------------------------------------
  // [VÉRIFIÉ] Taux maximal d'intérêts déductibles (art. 39-1-3° CGI) pour les
  // exercices clos du 30/11 au 30/12/2026. Le taux des clôtures au 31/12/2026
  // sera publié début 2027 : mettre à jour ici. Condition : capital entièrement libéré.
  tauxInteretsCCA: 0.0445,
  // Intérêts perçus par l'associé : PFU (mêmes taux que les dividendes ci-dessus).

  // --- Loyer du bureau à domicile -------------------------------------------
  loyerDomicile: {
    loyerAnnuelHypothese: 3600, // [HYPOTHÈSE] 300 €/mois, à ajuster (surface, loyer de marché)
    abattementMicroFoncier: 0.30, // [VÉRIFIÉ] micro-foncier (loyers bruts ≤ 15 000 €/an)
    psRevenusFonciers: 0.172,     // [VÉRIFIÉ] revenus fonciers exclus de la hausse LFSS 2026
  },

  // --- Arbitrage salaire / dividendes [HYPOTHÈSE] ---------------------------
  // Rémunération conservée au minimum : 1 PASS (brut pour un assimilé salarié,
  // net pour un TNS) = droits à la retraite de base acquis au maximum. Ajustable.
  remunerationPlancherPASS: 1,
  pasRecherche: 500,           // pas de la recherche du mix optimal (€)

  // --- Offre --------------------------------------------------------------
  offre: {
    nom: 'Plan Cash Dirigeant',
    prixHT: 3500,
    delaiJours: 30,
  },
};
