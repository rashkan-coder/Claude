// Paramètres fiscaux et sociaux utilisés par l'audit de rémunération.
// Tout chiffre réglementaire est centralisé ici : une mise à jour annuelle
// ne doit toucher que ce fichier. Chaque valeur indique son statut :
//   - "vérifié"   : recoupé sur une source publique (service-public, BOFiP, URSSAF…)
//   - "estimation": modèle simplifié assumé (ordre de grandeur, pas un calcul de paie)
// Dernière revue : novembre 2026.

export const PARAMS = {
  annee: 2026,

  // Plafond annuel de la Sécurité sociale 2026 — vérifié (arrêté du 22/12/2025).
  PASS: 48060,

  // Barème IR 2026 applicable aux revenus 2025 (LF 2026, +0,9 %) — vérifié.
  // Utilisé tel quel pour simuler l'année en cours.
  baremeIR: [
    { jusqua: 11600, taux: 0 },
    { jusqua: 29579, taux: 0.11 },
    { jusqua: 84577, taux: 0.30 },
    { jusqua: 181917, taux: 0.41 },
    { jusqua: Infinity, taux: 0.45 },
  ],
  // Plafonnement du quotient familial par demi-part — vérifié (1 807 €).
  plafondDemiPart: 1807,
  // Décote — seuils publiés pour l'imposition des revenus 2025.
  decote: { seul: 897, couple: 1483, taux: 0.4525 },

  // Impôt sur les sociétés — taux réduit PME 15 % jusqu'à 42 500 €, puis 25 %.
  IS: { seuilReduit: 42500, tauxReduit: 0.15, tauxNormal: 0.25 },

  // Revenus de capitaux mobiliers (dividendes) — LFSS 2026 : CSG +1,4 pt
  // sur les produits de placement => prélèvements sociaux 18,6 %, PFU 31,4 % — vérifié.
  dividendes: {
    pfuIR: 0.128,
    ps: 0.186,
    abattementBareme: 0.40,
    csgDeductible: 0.068,
  },
  // Revenus fonciers : prélèvements sociaux maintenus à 17,2 % (hors hausse LFSS 2026).
  psFoncier: 0.172,
  abattementMicroFoncier: 0.30,

  // CSG/CRDS sur intéressement, participation, abondement.
  csgCrdsEpargneSalariale: 0.097,

  // Forfait social (vérifié) : 0 % sur intéressement < 250 salariés,
  // 0 % sur participation et abondement < 50 salariés, 20 % sinon.
  forfaitSocial: { normal: 0.20 },

  // Plafonds épargne salariale (en % du PASS) — vérifiés.
  plafonds: {
    interessementIndividuel: 0.75, // 36 045 €
    interessementGlobal: 0.20,     // 20 % de la masse salariale brute (+ rém. dirigeant)
    abondementPEE: 0.08,           // 3 844,80 €
    abondementPERECO: 0.16,        // 7 689,60 €
  },

  // Plancher du plafond épargne retraite (10 % du PASS N-1 = 47 100 €) si l'avis
  // d'imposition n'est pas lu.
  plafondPERMinimum: 4710,

  // Barème kilométrique fiscal (inchangé depuis 2024, reconduit pour les revenus 2025) — vérifié (5 CV : 0,636).
  // [a, b] pour chaque tranche : montant = d × a + b. Véhicule électrique : +20 %.
  baremeKm: {
    3: [[0.529, 0], [0.316, 1065], [0.370, 0]],
    4: [[0.606, 0], [0.340, 1330], [0.407, 0]],
    5: [[0.636, 0], [0.357, 1395], [0.427, 0]],
    6: [[0.665, 0], [0.374, 1457], [0.447, 0]],
    7: [[0.697, 0], [0.394, 1515], [0.470, 0]],
  },

  // --- Modèles sociaux simplifiés (estimation) ---------------------------
  // Assimilé salarié (président de SAS, gérant minoritaire) sans contrat de
  // travail : pas d'assurance chômage. Taux usuels cadre, tranche 1 (≤ PASS)
  // et tranche 2 (PASS à 8 PASS).
  assimile: {
    patronalT1: 0.392,
    patronalT2: 0.367,
    salarialT1: 0.2085,
    salarialT2: 0.198,
    csgNonDeductible: 0.029 * 0.9825, // CSG non déductible + CRDS, assiette 98,25 %
    plafondT2: 8,
  },

  // TNS (gérant majoritaire SARL/EURL, EI) : cotisations totales (CSG/CRDS
  // comprises) en fonction de la rémunération nette perçue. Points d'ancrage
  // d'ordres de grandeur, interpolés linéairement (estimation).
  tnsCotisations: [
    [0, 1100], [10000, 5000], [20000, 9200], [30000, 13600], [40000, 18000],
    [60000, 26000], [80000, 31500], [100000, 36000], [150000, 46000],
    [200000, 55000], [300000, 72000],
  ],
  tnsPenteAuDela: 0.17,
  tnsCsgNonDeductible: 0.029 * 0.74, // part non déductible, assiette après abattement 26 %

  // Abattement de 10 % pour frais professionnels sur salaires (plafond par
  // personne, arrondi — estimation à actualiser chaque année).
  abattement10Plafond: 14300,

  // Plafonds de déductibilité de l'amortissement des véhicules de tourisme
  // (électrique < 20 g CO2 : 30 000 € ; thermique 50-160 g : 18 300 €).
  plafondAmortVehicule: { electrique: 30000, thermique: 18300 },

  // Rémunération minimale pour valider 4 trimestres de retraite (600 h × SMIC
  // horaire ≈ 7 200 € brut en 2026 — estimation arrondie).
  brutMin4Trimestres: 7200,

  // Assurance chômage : durée maximale d'indemnisation (jours calendaires)
  // depuis la réforme de 2023 (coefficient 0,75).
  dureeMaxARE: { moins53: 548, de53a54: 685, plus55: 822 },

  // Avantage en nature véhicule de société (achat) : 15 % du coût TTC par an
  // (20 % avec carburant). Électrique : abattement 70 % plafonné à 4 582 €.
  vehicule: { tauxAN: 0.15, abattementElec: 0.70, plafondAbattementElec: 4582 },
};

export const fmt = (n, dec = 0) =>
  (Number.isFinite(n) ? n : 0).toLocaleString("fr-FR", {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
export const eur = (n) => `${fmt(Math.round(n))} €`;
