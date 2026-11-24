// Interface de l'audit de rémunération — Captain Invest.
import { PARAMS as P, eur, fmt } from "./params.js";
import { auditer, FORMES, totalGain } from "./engine.js";
import { assimile, tns, tnsDepuisCout } from "./fiscal.js";
import {
  lireFichierGrandLivre, analyserGrandLivre, texteDepuisPDF, analyserAvis, num,
} from "./parsers.js";

const CALENDLY = "https://calendly.com/rashan-kadioglu/diagnostic-strategique?back=1";
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// --- État ---------------------------------------------------------------------
const defauts = () => ({
  forme: "sas", isReduit: true, garderMinimumRetraite: true,
  ca: 0, resultatAvantIS: 0, remDirigeant: 0, chargesDirigeant: 0, dividendes: 0,
  reserves: 0, capitalEtCCA: 0, masseSalariale: 0, effectif: 0,
  rniAvis: 0, autresRevenus: 0, autresAuto: true, parts: 1, couple: false, plafondPER: 0,
  vehiculeMode: "aucun",
  bureau: { actif: false, statut: "locataire", loyerMensuel: 0, chargesMensuelles: 0, surfaceTotale: 0, surfacePro: 0, loyerMarcheM2: 15, dejaEnPlace: false },
  ik: { actif: false, km: 0, cv: 5, electrique: false, dejaRembourse: 0 },
  vehicule: { actif: false, prixTTC: 0, coutAnnuel: 0, electrique: true },
  frais: { montant: 0 },
  epargne: { interessement: false, pee: false, pereco: false, participation: false, montantInteressement: null },
  chomage: { are: false, dateDebut: "", age: 45, dureeJours: 0, capacite: 0 },
});

const S = { step: 0, d: defauts(), src: {}, gl: null, glNom: "", glErr: "", avis: null, avisNom: "", avisErr: "", exclus: new Set(), res: null };

const get = (path) => path.split(".").reduce((o, k) => o?.[k], S.d);
function set(path, v) {
  const ks = path.split("."); let o = S.d;
  for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
  o[ks.at(-1)] = v;
}

// Revenu imposable du dirigeant (pour isoler les « autres revenus » du foyer).
function imposableDirigeant(d) {
  const ab = (x) => Math.max(0, x - Math.min(0.1 * x, P.abattement10Plafond));
  const regime = FORMES[d.forme].regime;
  if (regime === "assimile") return ab(assimile(d.remDirigeant).netImposable);
  if (regime === "tns_is") return ab(tns(d.remDirigeant).netImposable);
  return tnsDepuisCout(d.resultatAvantIS + d.chargesDirigeant).netImposable;
}
function donneesMoteur() {
  const d = structuredClone(S.d);
  if (d.autresAuto) d.autresRevenus = Math.max(0, d.rniAvis - imposableDirigeant(d));
  d.ik.actif = d.vehiculeMode === "perso";
  d.vehicule.actif = d.vehiculeMode === "societe";
  return d;
}
function calculer() {
  try { S.res = auditer(donneesMoteur()); } catch (e) { console.error(e); S.res = null; }
  return S.res;
}
const totalAffiche = (res) => res.leviers
  .filter((l) => l.statut === "inclus" && !S.exclus.has(l.id))
  .reduce((t, l) => ({ IS: t.IS + l.gain.IS, IR: t.IR + l.gain.IR, social: t.social + l.gain.social }), { IS: 0, IR: 0, social: 0 });

// --- Composants de formulaire ---------------------------------------------
function champ(label, path, o = {}) {
  const v = get(path);
  const type = o.type || "money";
  const id = `f-${path.replace(/\./g, "-")}`;
  const src = o.src ? `<span class="src src-${S.src[o.src] || "saisi"}">${({ gl: "Grand livre", avis: "Avis d'imposition", estime: "Estimé", saisi: "À vérifier" })[S.src[o.src] || "saisi"]}</span>` : "";
  let input;
  if (type === "date") input = `<input id="${id}" type="date" data-k="${path}" value="${esc(v)}">`;
  else if (type === "select") input = `<select id="${id}" data-k="${path}" ${o.rerender ? "data-rerender" : ""}>${o.options.map(([val, l]) => `<option value="${val}" ${String(v) === String(val) ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  else {
    const affiche = v == null || v === "" ? "" : type === "dec" ? String(v).replace(".", ",") : fmt(v);
    input = `<input id="${id}" type="text" inputmode="${type === "dec" ? "decimal" : "numeric"}" data-k="${path}" data-t="${type}" value="${affiche}" placeholder="${o.ph ?? "0"}" ${o.disabled ? "disabled" : ""}>`;
  }
  const suffix = o.suffix ?? (type === "money" ? "€" : "");
  return `<div class="fld ${o.wide ? "wide" : ""}"><label for="${id}">${label}${src}</label><div class="inp">${input}${suffix ? `<span class="sfx">${suffix}</span>` : ""}</div>${o.hint ? `<p class="hint">${o.hint}</p>` : ""}</div>`;
}
function chips(path, options, rerender = true) {
  const v = String(get(path));
  return `<div class="chips" role="radiogroup">${options.map(([val, l, sub]) => `
    <label class="chip ${v === String(val) ? "on" : ""}"><input type="radio" name="${path}" value="${val}" data-k="${path}" ${rerender ? "data-rerender" : ""} ${v === String(val) ? "checked" : ""}><span>${l}</span>${sub ? `<small>${sub}</small>` : ""}</label>`).join("")}</div>`;
}
function bascule(path, label, sub = "") {
  return `<label class="switch"><input type="checkbox" data-k="${path}" data-rerender ${get(path) ? "checked" : ""}><span class="track" aria-hidden="true"></span><span class="sw-txt"><b>${label}</b>${sub ? `<small>${sub}</small>` : ""}</span></label>`;
}
function carte(icone, titre, contenu, intro = "") {
  return `<section class="qcard"><header><span class="qi" aria-hidden="true">${icone}</span><div><h3>${titre}</h3>${intro ? `<p>${intro}</p>` : ""}</div></header>${contenu}</section>`;
}
const I = {
  doc: '<svg viewBox="0 0 24 24"><path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h8"/></svg>',
  avis: '<svg viewBox="0 0 24 24"><path d="M4 3h16v18l-3-2-3 2-2-2-2 2-3-2-3 2z"/><path d="M8 8h8M8 12h5"/></svg>',
  building: '<svg viewBox="0 0 24 24"><path d="M3 21h18M5 21V5l7-3v19M12 9h7v12M8 8h1M8 12h1M8 16h1M15 13h1M15 17h1"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="m3 11 9-8 9 8M5 10v11h14V10"/><path d="M10 21v-6h4v6"/></svg>',
  car: '<svg viewBox="0 0 24 24"><path d="M5 17H3v-5l2-5h14l2 5v5h-2"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/><path d="M5 12h14"/></svg>',
  piggy: '<svg viewBox="0 0 24 24"><path d="M19 9c1.5 1 2 2.3 2 4h-2l-1 3h-2v2h-3v-2H9v2H6v-3c-1.8-1-3-2.8-3-5 0-3.3 3.6-6 8-6 1.4 0 2.7.3 3.8.8L18 3v4"/><circle cx="15" cy="10" r=".6"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>',
};

// --- Étapes -----------------------------------------------------------------------
function etape1() {
  const zone = (id, titre, sous, accept, etat, nom, err, icone) => `
    <label class="drop ${etat ? "ok" : ""} ${err ? "err" : ""}" for="${id}" data-drop="${id}">
      <input type="file" id="${id}" accept="${accept}">
      <span class="drop-ic" aria-hidden="true">${etat ? I.check : icone}</span>
      <span class="drop-t">${titre}</span>
      <span class="drop-s">${etat ? esc(etat) : err ? esc(err) : sous}</span>
      ${nom ? `<span class="drop-f">${esc(nom)}</span>` : `<span class="drop-btn">${I.upload} Choisir un fichier ou glisser-déposer</span>`}
    </label>`;
  const g = S.gl, a = S.avis;
  return `
    <p class="kicker">Étape 1 sur 3</p>
    <h2>Déposez vos deux documents</h2>
    <p class="helper">Lus et analysés uniquement dans votre navigateur&nbsp;: rien n'est envoyé ni conservé. Vous pourrez tout vérifier et corriger à l'étape&nbsp;3.</p>
    <div class="drops">
      ${zone("file-gl", "Dernier grand livre", "Export FEC (.txt), CSV ou Excel depuis votre logiciel comptable", ".txt,.csv,.tsv,.xlsx,.xls,.ods,.pdf",
        g ? `${fmt(g.nbEcritures)} écritures lues${g.exercice ? ` · exercice ${g.exercice}` : ""}` : "", S.glNom, S.glErr, I.doc)}
      ${zone("file-avis", "Dernier avis d'imposition", "PDF téléchargé depuis impots.gouv.fr", ".pdf",
        a ? `Avis lu${a.annee ? ` · revenus ${a.annee}` : ""}${a.parts ? ` · ${String(a.parts).replace(".", ",")} parts` : ""}` : "", S.avisNom, S.avisErr, I.avis)}
    </div>
    <div class="alt-row">
      <button class="link-button" type="button" data-demo>Essayer avec un cas type</button>
      <a class="link-button" href="exemple-grand-livre-FEC.txt" download>Télécharger un FEC d'exemple</a>
      <button class="link-button" type="button" data-go="2">Je n'ai pas mes documents : saisie manuelle</button>
    </div>
    <div class="nav"><span></span><button class="button" type="button" data-go="2">Continuer <span aria-hidden="true">→</span></button></div>`;
}

function etape2() {
  const d = S.d;
  const regime = FORMES[d.forme].regime;
  const forme = carte(I.building, "Votre société", `
      ${chips("forme", [["sas", "SAS / SASU", "Président assimilé salarié"], ["sarl_maj", "SARL / EURL à l'IS", "Gérant majoritaire (TNS)"], ["sarl_min", "SARL", "Gérant minoritaire"], ["ei_ir", "EI / EURL à l'IR", "Bénéfice imposé à l'IR"]])}
      <div class="grid2">
        ${champ("Nombre de salariés (hors dirigeant)", "effectif", { type: "int", suffix: "", hint: "Conditionne l'accès à l'épargne salariale et le forfait social." })}
        ${regime === "tns_ir" ? "" : champ("Taux réduit d'IS à 15 %", "isReduit", { type: "select", options: [["true", "Oui (PME éligible)"], ["false", "Non"]] })}
      </div>`);

  const b = d.bureau;
  const bureau = carte(I.home, "Logement et bureau à domicile", `
      ${bascule("bureau.actif", "Je travaille (aussi) depuis mon domicile", "Une pièce dédiée à l'activité")}
      ${b.actif ? `
        ${chips("bureau.statut", [["locataire", "Je suis locataire"], ["proprietaire", "Je suis propriétaire"]])}
        <div class="grid2">
          ${champ("Surface totale du logement", "bureau.surfaceTotale", { type: "int", suffix: "m²" })}
          ${champ("Surface du bureau", "bureau.surfacePro", { type: "int", suffix: "m²" })}
          ${b.statut === "locataire"
            ? champ("Loyer mensuel", "bureau.loyerMensuel", { suffix: "€/mois" }) + champ("Charges mensuelles (énergie, internet…)", "bureau.chargesMensuelles", { suffix: "€/mois" })
            : champ("Loyer de marché", "bureau.loyerMarcheM2", { suffix: "€/m²/mois", hint: "Prix de location d'un bureau comparable dans votre ville." })}
        </div>
        ${bascule("bureau.dejaEnPlace", "Déjà refacturé à la société")}` : ""}`);

  const vm = d.vehiculeMode;
  const vehicule = carte(I.car, "Déplacements professionnels", `
      ${chips("vehiculeMode", [["aucun", "Peu ou pas de déplacements"], ["perso", "Véhicule personnel", "Indemnités kilométriques"], ["societe", "Envisager un véhicule de société", "Avantage en nature"]])}
      ${vm === "perso" ? `<div class="grid2">
        ${champ("Kilomètres professionnels par an", "ik.km", { type: "int", suffix: "km" })}
        ${champ("Puissance fiscale", "ik.cv", { type: "select", options: [[3, "3 CV et moins"], [4, "4 CV"], [5, "5 CV"], [6, "6 CV"], [7, "7 CV et plus"]] })}
        ${champ("IK déjà remboursées par la société", "ik.dejaRembourse", { suffix: "€/an" })}
        ${champ("Véhicule électrique", "ik.electrique", { type: "select", options: [["false", "Non"], ["true", "Oui (+20 %)"]] })}
      </div>` : ""}
      ${vm === "societe" ? `<div class="grid2">
        ${champ("Prix d'achat TTC", "vehicule.prixTTC")}
        ${champ("Coût annuel pour la société", "vehicule.coutAnnuel", { suffix: "€/an", hint: "Amortissement ou loyer, assurance, entretien, énergie." })}
        ${champ("Motorisation", "vehicule.electrique", { type: "select", options: [["true", "Électrique"], ["false", "Thermique / hybride"]] })}
      </div>` : ""}
      ${S.gl?.vehiculeSociete ? `<p class="note">Votre grand livre comporte déjà un véhicule immobilisé (compte 2182).</p>` : ""}`);

  const frais = carte(I.user, "Frais payés personnellement", `
      <div class="grid2">${champ("Téléphone, internet, matériel informatique", "frais.montant", { suffix: "€/an", hint: "Ce que vous réglez aujourd'hui de votre poche pour un usage professionnel." })}</div>`);

  const e = d.epargne;
  const epargne = carte(I.piggy, "Épargne salariale déjà en place", `
      <div class="chips multi">
        ${[["interessement", "Intéressement"], ["participation", "Participation"], ["pee", "PEE"], ["pereco", "PERECO"]].map(([k, l]) => `
          <label class="chip ${e[k] ? "on" : ""}"><input type="checkbox" data-k="epargne.${k}" data-rerender ${e[k] ? "checked" : ""}><span>${l}</span></label>`).join("")}
      </div>
      ${regime === "tns_ir" ? `<p class="note">À l'IR, l'épargne salariale du dirigeant suit des règles propres : elle est signalée sans être chiffrée.</p>` : ""}`,
    "Cochez ce qui existe déjà dans votre société.");

  const c = d.chomage;
  const chomage = carte(I.clock, "Allocations chômage du dirigeant", `
      ${bascule("chomage.are", "Je perçois l'ARE (maintien des droits à la création ou reprise)")}
      ${c.are ? `<div class="grid2">
        ${champ("Date d'ouverture des droits", "chomage.dateDebut", { type: "date" })}
        ${champ("Votre âge à l'ouverture des droits", "chomage.age", { type: "int", suffix: "ans" })}
        ${champ("Durée des droits notifiée", "chomage.dureeJours", { type: "int", suffix: "jours", ph: "auto", hint: "Laissez vide : durée maximale selon l'âge (548, 685 ou 822 jours)." })}
        ${champ("Capacité de versement PERECO", "chomage.capacite", { suffix: "€", ph: "plafond", hint: "Laissez vide pour retenir votre plafond épargne retraite." })}
      </div>` : ""}`,
    "La fin de vos droits ouvre un cas de déblocage anticipé du PERECO.");

  const retraite = carte(I.user, "Vos priorités", `
      ${bascule("garderMinimumRetraite", "Conserver une rémunération minimale", "Environ 7 200 € brut par an pour valider 4 trimestres de retraite")}`);

  return `
    <p class="kicker">Étape 2 sur 3</p>
    <h2>Ce que vos documents ne disent pas</h2>
    <p class="helper">Quelques réponses rapides pour activer les leviers qui vous concernent.</p>
    ${forme}${bureau}${vehicule}${frais}${epargne}${chomage}${retraite}
    <div class="nav"><button class="button ghost" type="button" data-go="1">← Retour</button><button class="button" type="button" data-go="3">Vérifier mes chiffres <span aria-hidden="true">→</span></button></div>`;
}

function etape3() {
  const d = S.d;
  const regime = FORMES[d.forme].regime;
  const autresCalc = Math.max(0, d.rniAvis - imposableDirigeant(d));
  const remLabel = regime === "assimile" ? "Salaire brut annuel du dirigeant" : regime === "tns_is" ? "Rémunération nette du gérant (compte 644)" : "Rémunération / prélèvements de l'exploitant";
  return `
    <p class="kicker">Étape 3 sur 3</p>
    <h2>Vérifiez les chiffres retenus</h2>
    <p class="helper">Les montants lus dans vos documents sont signalés. Corrigez ce qui ne correspond pas : l'estimation à droite se met à jour en direct.</p>
    ${carte(I.building, "Société — dernier exercice", `<div class="grid2">
      ${champ("Chiffre d'affaires", "ca", { src: "ca" })}
      ${champ(regime === "tns_ir" ? "Résultat comptable" : "Résultat avant impôt sur les sociétés", "resultatAvantIS", { src: "resultatAvantIS", hint: "Après rémunération du dirigeant et charges sociales." })}
      ${regime === "tns_ir" ? champ("Cotisations sociales de l'exploitant (646)", "chargesDirigeant", { src: "chargesDirigeant" }) : champ(remLabel, "remDirigeant", { src: "remDirigeant", hint: regime === "assimile" ? "Si vos salaires ne distinguent pas le dirigeant, saisissez-le ici." : "" })}
      ${regime === "tns_ir" ? "" : champ("Dividendes versés dans l'année", "dividendes", { src: "dividendes" })}
      ${regime === "tns_ir" ? "" : champ("Réserves et report à nouveau distribuables", "reserves", { src: "reserves" })}
      ${regime === "tns_is" ? champ("Capital, primes et comptes courants", "capitalEtCCA", { src: "capitalEtCCA", hint: "Les dividendes au-delà de 10 % de ce montant supportent des cotisations TNS." }) : ""}
      ${champ("Masse salariale brute des salariés", "masseSalariale", { src: "masseSalariale" })}
    </div>
    ${S.gl?.compteCourantDebiteur > 0 ? `<p class="note warn">Compte courant d'associé débiteur de ${eur(S.gl.compteCourantDebiteur)} : interdit pour les dirigeants de SARL et SA, et requalifiable en revenu distribué. À régulariser.</p>` : ""}`)}
    ${carte(I.avis, "Foyer fiscal — dernier avis d'imposition", `<div class="grid2">
      ${champ("Revenu net imposable du foyer", "rniAvis", { src: "rniAvis" })}
      ${champ("Nombre de parts", "parts", { type: "dec", suffix: "parts", src: "parts" })}
      ${champ("Imposition", "couple", { type: "select", options: [["true", "Couple marié / pacsé"], ["false", "Personne seule"]] })}
      ${champ("Plafond épargne retraite disponible", "plafondPER", { src: "plafondPER", hint: "Figure en fin d'avis (« plafond pour les cotisations versées »)." })}
      ${champ("Autres revenus imposables du foyer", "autresRevenus", { disabled: d.autresAuto, ph: fmt(autresCalc), hint: d.autresAuto ? `Calculé : revenu du foyer − rémunération du dirigeant (${eur(autresCalc)}).` : "Saisie manuelle." })}
      <div class="fld">${bascule("autresAuto", "Calcul automatique")}</div>
    </div>`)}
    <div class="nav"><button class="button ghost" type="button" data-go="2">← Retour</button><button class="button cta-glow" type="button" data-go="4">Voir mon potentiel <span aria-hidden="true">→</span></button></div>`;
}

// --- Panneau d'estimation en direct ---------------------------------------
function renderLive() {
  const live = $("#live");
  if (S.step < 2) {
    live.innerHTML = `<div class="live-card"><p class="live-k">Ce que vous obtiendrez</p>
      <ul class="live-list">
        <li>${I.check}Le montant annuel des gains possibles</li>
        <li>${I.check}Ventilé en IS, IR et charges sociales</li>
        <li>${I.check}Levier par levier, avec les conditions</li>
        <li>${I.check}Votre mix salaire / dividendes optimal</li>
        <li>${I.check}La forme sociale la plus économe</li>
      </ul></div>`;
    return;
  }
  const res = calculer();
  if (!res) { live.innerHTML = ""; return; }
  const t = totalAffiche(res), tot = totalGain(t);
  const ok = S.d.resultatAvantIS > 0 || S.d.remDirigeant > 0;
  live.innerHTML = `<div class="live-card dark">
    <p class="live-k">Potentiel estimé</p>
    <p class="live-v">${ok ? eur(tot) : "—"}<small>${ok ? " / an" : ""}</small></p>
    ${ok ? barre(t, true) : `<p class="live-s">Renseignez au moins le résultat de votre société.</p>`}
    <p class="live-s">${ok ? `${res.leviers.filter((l) => l.statut === "inclus").length} leviers identifiés` : ""}</p>
  </div>`;
}

// Barre empilée IS / IR / social.
const COUL = { IS: "var(--c-is)", IR: "var(--c-ir)", social: "var(--c-soc)" };
const NOMS = { IS: "Impôt sur les sociétés", IR: "Impôt sur le revenu", social: "Charges sociales" };
function barre(t, compact = false) {
  // Barres divergentes : un levier peut augmenter un impôt pour en réduire un autre davantage.
  const parts = ["IS", "IR", "social"].map((k) => [k, t[k]]);
  const max = Math.max(1, ...parts.map(([, v]) => Math.abs(v)));
  return `<ul class="div-bars ${compact ? "compact" : ""}">${parts.map(([k, v]) => `
      <li><span class="db-l"><i style="background:${COUL[k]}"></i>${compact ? (k === "social" ? "Social" : k) : NOMS[k]}</span>
      <span class="db-t"><span class="${v < 0 ? "neg" : "pos"}" style="width:${(Math.abs(v) / max) * 50}%;background:${COUL[k]}"></span></span>
      <b>${v >= 0 ? "+" : "−"}${eur(Math.abs(v))}</b></li>`).join("")}</ul>
    ${parts.some(([, v]) => v < 0) ? `<p class="db-n">Un montant négatif est un surcoût compensé par les autres lignes.</p>` : ""}`;
}

// --- Résultats -------------------------------------------------------------------
const STATUTS = {
  inclus: ["Compté", "ok"], a_verifier: ["À vérifier", "warn"], deja_en_place: ["Déjà en place", "neutral"],
  non_eligible: ["Non éligible", "neutral"], non_applicable: ["Non applicable", "neutral"], hors_total: ["Piste complémentaire", "info"],
};

function renderResultats() {
  const res = calculer();
  const el = $("#resultats");
  if (!res) { el.innerHTML = `<p class="error">Le calcul n'a pas abouti : vérifiez les montants saisis.</p>`; return; }
  const t = totalAffiche(res), tot = totalGain(t);
  const actuelTotal = res.actuel.total;
  const pct = actuelTotal > 0 ? Math.round((tot / actuelTotal) * 100) : 0;
  const leviers = [...res.leviers].sort((a, b) => ordre(a) - ordre(b) || totalGain(b.gain) - totalGain(a.gain));

  el.innerHTML = `<div class="results-inner">
    <div class="res-hero">
      <div>
        <p class="kicker light">Votre audit de rémunération</p>
        <h2>Vous pourriez économiser</h2>
        <p class="big"><span id="count" data-v="${Math.round(tot)}">${eur(tot)}</span><small>par an</small></p>
        <p class="res-sub">soit ${pct} % des ${eur(actuelTotal)} de prélèvements actuels liés à votre rémunération (IS, IR, charges sociales), à revenu net identique.</p>
      </div>
      <div class="res-break">
        <p class="live-k">Répartition des gains</p>
        ${barre(t)}
      </div>
    </div>

    <div class="kpis">
      <div class="kpi"><span>Prélèvements actuels</span><b>${eur(actuelTotal)}</b></div>
      <div class="kpi"><span>Après optimisation</span><b>${eur(actuelTotal - tot)}</b></div>
      <div class="kpi"><span>Revenu net conservé</span><b>${eur(res.cible)}</b></div>
      <div class="kpi"><span>Tranche marginale d'IR</span><b>${Math.round(res.tmi * 100)} %</b></div>
    </div>

    ${res.chomage ? chomageBloc(res) : ""}

    <h3 class="sec">Les leviers identifiés</h3>
    <p class="sec-sub">Décochez un levier pour l'exclure du total. Chaque carte détaille le calcul et les conditions.</p>
    <div class="levers">${leviers.map(carteLevier).join("")}</div>

    ${res.courbe.length > 2 ? `<h3 class="sec">Vos prélèvements selon le niveau de rémunération</h3>
      <p class="sec-sub">Pour un même revenu net de ${eur(res.cible)}, total IS + IR + charges sociales selon ${FORMES[S.d.forme].regime === "assimile" ? "le salaire brut" : "la rémunération nette"} retenu, le complément étant versé en dividendes.</p>
      <div class="chart-card">${courbe(res)}</div>` : ""}

    <h3 class="sec">Quelle forme sociale pour vous&nbsp;?</h3>
    <p class="sec-sub">Prélèvements annuels pour le même revenu net, avec le mix optimal de chaque forme.</p>
    <div class="chart-card">${formes(res)}</div>

    <details class="hyp">
      <summary>Méthode et hypothèses</summary>
      <ul>
        <li>Barèmes 2026 : PASS ${eur(P.PASS)}, barème IR 2026 (revenus 2025), IS 15 % jusqu'à 42 500 € puis 25 %, PFU 31,4 % (prélèvements sociaux 18,6 % depuis la LFSS 2026), forfait social et plafonds d'épargne salariale en vigueur.</li>
        <li>Principe : on compare ce que coûte un même revenu net servi par la rémunération et les dividendes avec ce qu'il coûte via chaque levier. Le gain est la baisse du total IS + IR + charges sociales.</li>
        <li>Les cotisations sont estimées par des taux moyens (assimilé salarié) et une grille d'ordres de grandeur (TNS) : ce n'est pas un calcul de paie.</li>
        <li>L'IR est calculé au niveau du foyer (quotient familial plafonné, décote), sans réductions ni crédits d'impôt. Les dividendes retiennent l'option la moins chère entre PFU et barème.</li>
        <li>La trésorerie conservée en société à l'IS n'est pas encore imposée chez l'associé : elle le sera lors d'une distribution future.</li>
        <li>Épargne salariale : sommes bloquées (5 ans pour le PEE, retraite pour le PERECO) hors cas de déblocage ; le coût de l'intéressement versé aux autres salariés n'est pas déduit.</li>
        <li>Les gains de plusieurs leviers ne s'additionnent pas toujours parfaitement : le total est une estimation, à affiner en rendez-vous.</li>
      </ul>
    </details>

    <div class="cta-final">
      <div>
        <h3>Transformez cette estimation en plan d'action</h3>
        <p>Rashan Kadioglu analyse avec vous ces leviers, valide les conditions avec votre expert-comptable et chiffre précisément votre stratégie.</p>
      </div>
      <div class="cta-actions">
        <a class="button cta-glow" href="${CALENDLY}" target="_blank" rel="noopener">Réserver mon diagnostic stratégique</a>
        <button class="button ghost light" type="button" data-print>Télécharger le rapport (PDF)</button>
        <button class="link-button light" type="button" data-go="3">Modifier mes données</button>
      </div>
    </div>
  </div>`;
  animerCompteur();
}
const ordre = (l) => ({ inclus: 0, a_verifier: 1, hors_total: 2, deja_en_place: 3, non_eligible: 4, non_applicable: 5 })[l.statut] ?? 6;

function carteLevier(l) {
  const g = totalGain(l.gain);
  const [lib, cls] = STATUTS[l.statut] || ["", "neutral"];
  const inclus = l.statut === "inclus";
  const actif = inclus && !S.exclus.has(l.id);
  const montrer = ["inclus", "a_verifier", "hors_total"].includes(l.statut);
  return `<article class="lever ${actif ? "" : "off"} st-${l.statut}">
    <div class="lv-head">
      <div>
        <span class="tag">${esc(l.categorie)}</span>
        <span class="status ${cls}">${lib}</span>
        <h4>${esc(l.titre)}</h4>
      </div>
      <div class="lv-gain">
        ${montrer ? `<b>${g >= 0 ? "+" : "−"}${eur(Math.abs(g))}</b><small>par an</small>` : ""}
        ${inclus ? `<label class="switch sm" title="Inclure dans le total"><input type="checkbox" data-exclu="${l.id}" ${actif ? "checked" : ""}><span class="track"></span><span class="sr">Inclure</span></label>` : ""}
      </div>
    </div>
    <p class="lv-txt">${esc(l.resume)}</p>
    ${montrer && g !== 0 ? `<ul class="lv-split">${["IS", "IR", "social"].filter((k) => Math.round(l.gain[k]) !== 0).map((k) => `<li><i style="background:${COUL[k]}"></i>${k === "social" ? "Social" : k} <b>${l.gain[k] >= 0 ? "+" : "−"}${eur(Math.abs(l.gain[k]))}</b></li>`).join("")}</ul>` : ""}
    <details><summary>Détail et conditions</summary>
      ${l.details?.length ? `<table class="lv-tab">${l.details.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>` : ""}
      <ul>${(l.conditions || []).map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
    </details>
  </article>`;
}

function chomageBloc(res) {
  const c = res.chomage;
  const total = c.duree;
  const ecoule = Math.min(total, Math.max(0, total - c.joursRestants));
  const pct = Math.round((ecoule / total) * 100);
  const passe = c.joursRestants <= 0;
  return `<div class="chomage ${passe ? "past" : ""}">
    <div class="ch-top">
      <div><p class="kicker">Chômage du dirigeant</p>
        <h3>${passe ? "Droits expirés le" : "Fin de vos droits ARE le"} ${c.fin.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</h3></div>
      <div class="ch-count"><b>${passe ? "0" : fmt(c.joursRestants)}</b><span>jours restants</span></div>
    </div>
    <div class="timeline" role="img" aria-label="Droits consommés à ${pct} %">
      <span class="tl-fill" style="width:${pct}%"></span><span class="tl-now" style="left:${pct}%"></span>
    </div>
    <div class="tl-lbl"><span>Ouverture · ${c.debut.toLocaleDateString("fr-FR")}</span><span>Aujourd'hui</span><span>Expiration · ${c.fin.toLocaleDateString("fr-FR")}</span></div>
    <ol class="ch-steps">
      <li><b>Avant l'expiration</b> : alimentez le PERECO (intéressement, abondement, versements volontaires déductibles).</li>
      <li><b>À l'expiration</b> : demandez l'attestation de fin de droits à France Travail.</li>
      <li><b>Ensuite</b> : demande de déblocage anticipé auprès du gestionnaire du plan, sans délai imposé.</li>
    </ol>
  </div>`;
}

// Courbe : prélèvements totaux en fonction de la rémunération.
function courbe(res) {
  const pts = res.courbe;
  const W = 760, H = 280, m = { l: 64, r: 18, t: 18, b: 42 };
  const xs = pts.map((p) => p.rem), ys = pts.map((p) => p.total);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const yMin = Math.min(...ys, res.actuel.total) * 0.92, yMax = Math.max(...ys, res.actuel.total) * 1.04;
  const X = (v) => m.l + ((v - x0) / (x1 - x0 || 1)) * (W - m.l - m.r);
  const Y = (v) => H - m.b - ((v - yMin) / (yMax - yMin || 1)) * (H - m.t - m.b);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${X(p.rem).toFixed(1)},${Y(p.total).toFixed(1)}`).join("");
  const ticksY = Array.from({ length: 4 }, (_, i) => yMin + ((yMax - yMin) * i) / 3);
  const ticksX = Array.from({ length: 5 }, (_, i) => x0 + ((x1 - x0) * i) / 4);
  const k = (v) => `${fmt(Math.round(v / 1000))} k€`;
  const pt = (rem, tot, cls, lab) => `<g class="${cls}"><circle cx="${X(rem)}" cy="${Y(tot)}" r="6"/><text x="${X(rem)}" y="${Y(tot) - 12}" text-anchor="${X(rem) > W - 140 ? "end" : X(rem) < 140 ? "start" : "middle"}" dx="${X(rem) < 140 ? 10 : X(rem) > W - 140 ? -10 : 0}">${lab}</text></g>`;
  const showActuel = res.actuel.rem >= x0 && res.actuel.rem <= x1;
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" role="img" aria-label="Prélèvements totaux selon la rémunération ; minimum de ${eur(res.opt.total)} pour ${eur(res.opt.rem)}">
    ${ticksY.map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ax" x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${k(v)}</text>`).join("")}
    ${ticksX.map((v) => `<text class="ax" x="${X(v)}" y="${H - m.b + 20}" text-anchor="middle">${k(v)}</text>`).join("")}
    <text class="ax" x="${(W + m.l) / 2}" y="${H - 6}" text-anchor="middle">${FORMES[S.d.forme].regime === "assimile" ? "Salaire brut annuel" : "Rémunération nette annuelle"}</text>
    <path class="line" d="${path}"/>
    ${showActuel ? pt(res.actuel.rem, res.actuel.total, "p-now", `Actuel · ${k(res.actuel.total)}`) : ""}
    ${pt(res.opt.rem, res.opt.total, "p-opt", `Optimum · ${k(res.opt.total)}`)}
    <g class="hover" hidden><line class="cross" y1="${m.t}" y2="${H - m.b}"/><circle r="5"/></g>
    <rect class="hit" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"
      data-x0="${x0}" data-x1="${x1}" data-ml="${m.l}" data-w="${W - m.l - m.r}"/>
  </svg><div class="tip" hidden></div>`;
}

function formes(res) {
  const v = res.formes.filter((f) => f.total != null);
  const max = Math.max(...v.map((f) => f.total)) || 1;
  const min = Math.min(...v.map((f) => f.total));
  return `<div class="bars">${v.map((f) => `
    <div class="bar-row ${f.total === min ? "best" : ""}">
      <span class="bar-l">${esc(f.label)}${f.actuelle ? ' <em>actuelle</em>' : ""}${f.total === min ? ' <em class="b">la plus économe</em>' : ""}</span>
      <span class="bar-t"><span style="width:${(f.total / max) * 100}%"></span></span>
      <b>${eur(f.total)}</b>
    </div>`).join("")}</div>`;
}

function animerCompteur() {
  const el = $("#count");
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const fin = +el.dataset.v, t0 = performance.now(), d = 1100;
  const tick = (t) => {
    const p = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - p, 3);
    el.textContent = eur(fin * e);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// --- Navigation --------------------------------------------------------------------
function aller(step) {
  S.step = step;
  const ws = $("#audit"), resEl = $("#resultats");
  ws.hidden = step < 1 || step > 3;
  resEl.hidden = step !== 4;
  document.querySelectorAll(".stepper li").forEach((li) => {
    const n = +li.dataset.step;
    li.classList.toggle("done", n < step);
    li.classList.toggle("cur", n === step);
    li.setAttribute("aria-current", n === step ? "step" : "false");
  });
  if (step >= 1 && step <= 3) {
    $("#panel").innerHTML = [null, etape1, etape2, etape3][step]();
    renderLive();
    ws.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (step === 4) {
    renderResultats();
    resEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

// --- Import des documents --------------------------------------------------------
function appliquerGL(g) {
  const d = S.d, put = (k, v) => { if (v != null && Number.isFinite(v)) { d[k] = Math.round(v); S.src[k] = "gl"; } };
  put("ca", g.ca);
  put("masseSalariale", g.masseSalariale);
  put("reserves", g.reserves);
  put("dividendes", g.dividendes);
  put("capitalEtCCA", g.capital + g.comptesCourants);
  if (g.remDirigeantTNS > 0) {
    d.forme = d.forme === "sas" ? "sarl_maj" : d.forme;
    put("remDirigeant", g.remDirigeantTNS); put("chargesDirigeant", g.chargesDirigeantTNS);
  } else if (g.salaireDirigeant > 0) put("remDirigeant", g.salaireDirigeant);
  put("resultatAvantIS", g.resultatAvantIS);
  d.epargne.interessement ||= g.interessement;
  d.epargne.participation ||= g.participation;
  d.epargne.pee ||= g.pee || g.abondement;
  d.epargne.pereco ||= g.pereco;
}
function appliquerAvis(a) {
  const d = S.d;
  if (a.revenuImposable) { d.rniAvis = Math.round(a.revenuImposable); S.src.rniAvis = "avis"; }
  else if (a.rfr) { d.rniAvis = Math.round(a.rfr); S.src.rniAvis = "avis"; }
  if (a.parts) { d.parts = a.parts; S.src.parts = "avis"; }
  if (a.couple != null) d.couple = a.couple;
  if (a.plafondPER) { d.plafondPER = Math.round(a.plafondPER); S.src.plafondPER = "avis"; }
}

async function importer(id, file) {
  if (!file) return;
  if (id === "file-gl") {
    S.glNom = file.name; S.glErr = ""; S.gl = null;
    try {
      const ec = await lireFichierGrandLivre(file);
      if (!ec.length) throw new Error("Colonnes Compte / Débit / Crédit introuvables. Exportez le FEC ou un grand livre CSV.");
      S.gl = analyserGrandLivre(ec);
      appliquerGL(S.gl);
    } catch (e) { S.glErr = e.message; S.glNom = ""; }
  } else {
    S.avisNom = file.name; S.avisErr = ""; S.avis = null;
    try {
      const txt = await texteDepuisPDF(file);
      const a = analyserAvis(txt);
      if (!a.rfr && !a.revenuImposable && !a.parts) throw new Error("Avis non reconnu : vous pourrez saisir les montants à l'étape 3.");
      S.avis = a; appliquerAvis(a);
    } catch (e) { S.avisErr = e.message; S.avisNom = ""; }
  }
  if (S.step === 1) aller(1);
}

function demo() {
  S.d = defauts();
  Object.assign(S.d, {
    forme: "sas", ca: 336000, resultatAvantIS: 94840, remDirigeant: 48000, dividendes: 30000, reserves: 30000,
    capitalEtCCA: 10000, masseSalariale: 32000, effectif: 1, rniAvis: 81200, parts: 2.5, couple: true, plafondPER: 10600,
    vehiculeMode: "perso", frais: { montant: 960 },
  });
  Object.assign(S.d.bureau, { actif: true, statut: "locataire", loyerMensuel: 1650, chargesMensuelles: 180, surfaceTotale: 95, surfacePro: 12 });
  Object.assign(S.d.ik, { km: 9000, cv: 5 });
  const debut = new Date(); debut.setMonth(debut.getMonth() - 9);
  Object.assign(S.d.chomage, { are: true, dateDebut: debut.toISOString().slice(0, 10), age: 44 });
  for (const k of ["ca", "resultatAvantIS", "remDirigeant", "dividendes", "reserves", "masseSalariale"]) S.src[k] = "gl";
  for (const k of ["rniAvis", "parts", "plafondPER"]) S.src[k] = "avis";
  S.glNom = "exemple-grand-livre-FEC.txt"; S.gl = { nbEcritures: 152, exercice: 2025 };
  S.avisNom = "avis-exemple.pdf"; S.avis = { annee: "2025", parts: 2.5 };
  S.exclus.clear();
  aller(4);
}

// --- Événements ------------------------------------------------------------------
let tLive;
document.addEventListener("click", (ev) => {
  const go = ev.target.closest("[data-go]");
  if (go) { ev.preventDefault(); aller(+go.dataset.go); return; }
  if (ev.target.closest("[data-demo]")) { demo(); return; }
  if (ev.target.closest("[data-print]")) { document.querySelectorAll("#resultats details").forEach((d) => (d.open = true)); window.print(); }
  const st = ev.target.closest(".stepper li.done");
  if (st) aller(+st.dataset.step);
});

function lireValeur(el) {
  if (el.type === "checkbox") return el.checked;
  if (el.tagName === "SELECT" || el.type === "radio") {
    const v = el.value;
    return v === "true" ? true : v === "false" ? false : /^\d+$/.test(v) ? +v : v;
  }
  if (el.type === "date") return el.value;
  if (el.dataset.t === "dec") return el.value === "" ? 0 : num(el.value);
  if (el.value.trim() === "") return el.dataset.k === "epargne.montantInteressement" ? null : 0;
  return num(el.value);
}
document.addEventListener("change", (ev) => {
  const el = ev.target;
  if (el.id === "file-gl" || el.id === "file-avis") { importer(el.id, el.files[0]); return; }
  if (el.dataset.exclu) {
    el.checked ? S.exclus.delete(el.dataset.exclu) : S.exclus.add(el.dataset.exclu);
    const y = window.scrollY; renderResultats(); window.scrollTo(0, y);
    const c = $("#count"); if (c) c.textContent = eur(+c.dataset.v);
    return;
  }
  if (!el.dataset.k) return;
  set(el.dataset.k, lireValeur(el));
  if (el.dataset.k in S.src || S.src[el.dataset.k]) S.src[el.dataset.k] = "saisi";
  if (el.hasAttribute("data-rerender")) {
    const y = window.scrollY; $("#panel").innerHTML = [null, etape1, etape2, etape3][S.step](); window.scrollTo(0, y);
  }
  if (el.dataset.t && el.dataset.t !== "dec" && el.value.trim() !== "") el.value = fmt(num(el.value));
  renderLive();
});
document.addEventListener("input", (ev) => {
  const el = ev.target;
  if (!el.dataset.k || el.type === "checkbox" || el.type === "radio") return;
  set(el.dataset.k, lireValeur(el));
  clearTimeout(tLive); tLive = setTimeout(renderLive, 180);
});

// Glisser-déposer
["dragover", "dragleave", "drop"].forEach((t) => document.addEventListener(t, (ev) => {
  const z = ev.target.closest?.("[data-drop]");
  if (!z) return;
  ev.preventDefault();
  z.classList.toggle("over", t === "dragover");
  if (t === "drop") importer(z.dataset.drop, ev.dataTransfer.files[0]);
}));

// Infobulle de la courbe
document.addEventListener("pointermove", (ev) => {
  const hit = ev.target.closest?.(".curve .hit");
  const card = ev.target.closest?.(".chart-card");
  const tip = card?.querySelector(".tip");
  if (!hit || !S.res) { if (tip) tip.hidden = true; card?.querySelector(".hover")?.setAttribute("hidden", ""); return; }
  const svg = hit.ownerSVGElement, r = svg.getBoundingClientRect();
  const vbX = ((ev.clientX - r.left) / r.width) * svg.viewBox.baseVal.width;
  const { x0, x1, ml, w } = Object.fromEntries(Object.entries(hit.dataset).map(([k, v]) => [k, +v]));
  const rem = x0 + ((vbX - ml) / w) * (x1 - x0);
  const p = S.res.courbe.reduce((a, b) => (Math.abs(b.rem - rem) < Math.abs(a.rem - rem) ? b : a));
  const line = svg.querySelector(".hover"), path = svg.querySelector(".line");
  const px = ml + ((p.rem - x0) / (x1 - x0)) * w;
  // Ordonnée : on lit le point du tracé correspondant.
  const seg = path.getAttribute("d").split(/[ML]/).filter(Boolean)[S.res.courbe.indexOf(p)];
  const py = +seg.split(",")[1];
  line.removeAttribute("hidden");
  line.querySelector("line").setAttribute("x1", px); line.querySelector("line").setAttribute("x2", px);
  line.querySelector("circle").setAttribute("cx", px); line.querySelector("circle").setAttribute("cy", py);
  tip.hidden = false;
  tip.innerHTML = `<b>${FORMES[S.d.forme].regime === "assimile" ? "Salaire brut" : "Rémunération"} ${eur(p.rem)}</b>
    <span><i style="background:var(--c-is)"></i>IS ${eur(p.IS)}</span><span><i style="background:var(--c-ir)"></i>IR ${eur(p.IR)}</span>
    <span><i style="background:var(--c-soc)"></i>Social ${eur(p.social)}</span><span class="t">Total ${eur(p.total)}</span>`;
  const cr = card.getBoundingClientRect();
  const left = Math.min(cr.width - 190, Math.max(8, ev.clientX - cr.left + 14));
  tip.style.left = `${left}px`; tip.style.top = `${ev.clientY - cr.top - 20}px`;
});

// Démarrage
if (location.hash === "#exemple") demo();
