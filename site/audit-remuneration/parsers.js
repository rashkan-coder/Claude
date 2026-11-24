// Lecture des documents, entièrement dans le navigateur (aucun envoi serveur).
//  - Grand livre : FEC (.txt, tabulation ou |), export CSV, ou Excel (.xlsx via SheetJS)
//  - Avis d'imposition : PDF (texte extrait via pdf.js)

// --- Utilitaires -----------------------------------------------------------
export function num(v) {
  if (v == null) return 0;
  if (typeof v === "number") return v;
  let s = String(v).trim().replace(/[\s  €]/g, "");
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s) || s.endsWith("-");
  s = s.replace(/[()]/g, "").replace(/-$/, "");
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = parseFloat(s);
  return Number.isFinite(n) ? (neg ? -Math.abs(n) : n) : 0;
}

function splitLine(line, sep) {
  if (sep !== ";" && sep !== ",") return line.split(sep);
  const out = []; let cur = "", q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === sep && !q) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

// --- Grand livre -------------------------------------------------------------
// Transforme un texte (FEC / CSV) en lignes {compte, libelle, debit, credit, date}.
export function lireGrandLivreTexte(texte) {
  const lignes = texte.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lignes.length) return [];
  const tete = lignes[0];
  const sep = ["\t", "|", ";", ","].reduce((best, s) =>
    tete.split(s).length > tete.split(best).length ? s : best, "\t");
  const rows = lignes.map((l) => splitLine(l, sep).map((c) => c.replace(/^"|"$/g, "").trim()));
  return lireGrandLivreLignes(rows);
}

// rows : tableau de tableaux (CSV ou Excel).
export function lireGrandLivreLignes(rows) {
  // Repère la ligne d'en-tête dans les 15 premières lignes.
  let hi = -1, cols = null;
  for (let i = 0; i < Math.min(15, rows.length); i++) {
    const h = rows[i].map((c) => String(c ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""));
    const idx = (re) => h.findIndex((c) => re.test(c));
    const debit = idx(/^debit|^mouvement.*debit|debit$/);
    const credit = idx(/^credit|^mouvement.*credit|credit$/);
    if (debit >= 0 && credit >= 0) {
      hi = i;
      cols = {
        compte: idx(/^comptenum$|^compte$|^n.? ?compte|^numero de compte|^compte general|^compte num/),
        libCompte: idx(/^comptelib$|^libelle compte|^intitule/),
        libelle: idx(/^ecriturelib$|^libelle$|^libelle ecriture/),
        date: idx(/^ecrituredate$|^date$|^date ecriture/),
        debit, credit,
      };
      if (cols.compte < 0) cols.compte = idx(/compte/);
      break;
    }
  }
  if (hi < 0) return [];
  const out = [];
  let compteCourant = null, libCourant = "";
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i];
    let compte = cols.compte >= 0 ? String(r[cols.compte] ?? "").trim() : "";
    // Grand livre « édité » : le compte figure sur une ligne de titre (« 401000 Fournisseurs »).
    const premier = String(r[0] ?? "").trim();
    const titre = premier.match(/^(\d{3,})\s*[-–:]?\s*(.*)$/);
    if (!compte && titre && !num(r[cols.debit]) && !num(r[cols.credit])) {
      compteCourant = titre[1]; libCourant = titre[2]; continue;
    }
    if (!compte) compte = compteCourant;
    if (!compte || !/^\d/.test(compte)) continue;
    if (cols.compte < 0 && /total|solde|report/i.test(r.join(" "))) continue;
    out.push({
      compte: compte.replace(/\s/g, ""),
      libCompte: cols.libCompte >= 0 ? String(r[cols.libCompte] ?? "") : libCourant,
      libelle: cols.libelle >= 0 ? String(r[cols.libelle] ?? "") : "",
      date: cols.date >= 0 ? String(r[cols.date] ?? "") : "",
      debit: num(r[cols.debit]),
      credit: num(r[cols.credit]),
    });
  }
  return out;
}

// Synthèse comptable utile à l'audit.
export function analyserGrandLivre(ecritures) {
  const solde = (re) => ecritures.filter((e) => re.test(e.compte)).reduce((s, e) => s + e.debit - e.credit, 0);
  const credits = (re) => ecritures.filter((e) => re.test(e.compte)).reduce((s, e) => s + e.credit, 0);
  const libContient = (re) => ecritures.some((e) => re.test(`${e.libCompte} ${e.libelle}`));
  const charges = solde(/^6/);
  const produits = -solde(/^7/);
  const IS = solde(/^69[59]/);
  const participation = solde(/^691/);
  const resultat = produits - charges;
  const remExploitant = solde(/^644/);
  const cotExploitant = solde(/^646/);
  const salaires = solde(/^641/);
  // Ventilation dirigeant si les écritures de salaire le désignent explicitement.
  const salDirigeant = ecritures
    .filter((e) => /^641/.test(e.compte) && /(pr[ée]sident|dirigeant|g[ée]rant|mandat)/i.test(`${e.libCompte} ${e.libelle}`))
    .reduce((s, e) => s + e.debit - e.credit, 0);
  const annees = ecritures.map((e) => (e.date.match(/(20\d{2})/) || [])[1]).filter(Boolean);
  const exercice = annees.length ? Math.max(...annees.map(Number)) : null;

  return {
    nbEcritures: ecritures.length,
    exercice,
    ca: -solde(/^70/),
    resultat,
    resultatAvantIS: resultat + IS + participation,
    IS,
    remDirigeantTNS: remExploitant,
    chargesDirigeantTNS: cotExploitant,
    salaireDirigeant: salDirigeant,
    masseSalariale: Math.max(0, salaires - salDirigeant),
    dividendes: credits(/^457/),
    capital: -solde(/^10[14]/),
    comptesCourants: Math.max(0, -solde(/^455/)),
    compteCourantDebiteur: solde(/^455/) > 0 ? solde(/^455/) : 0,
    reserves: Math.max(0, -solde(/^1(06|1)/)),
    tresorerie: solde(/^5(0|1[2-7]|3)/),
    loyers: solde(/^613/),
    deplacements: solde(/^625/),
    telecom: solde(/^626/),
    vehiculeSociete: solde(/^2182/) > 0,
    interessement: libContient(/int[ée]ressement/i),
    participation: participation > 0 || libContient(/participation des salari/i),
    abondement: libContient(/abondement/i),
    pee: libContient(/\bPEE\b|plan d.[ée]pargne entreprise/i),
    pereco: libContient(/PERE?CO|PER COL/i),
  };
}

// --- Avis d'imposition -------------------------------------------------------
const NOMBRE = /(\d{1,3}(?:[   .]\d{3})+|\d+)(?:,(\d+))?/;

function apres(texte, label, fenetre = 120) {
  const re = new RegExp(label, "i");
  const m = re.exec(texte);
  if (!m) return null;
  const zone = texte.slice(m.index + m[0].length, m.index + m[0].length + fenetre);
  const n = zone.match(NOMBRE);
  return n ? num(n[0]) : null;
}

export function analyserAvis(texte) {
  const t = texte.replace(/\s+/g, " ");
  const r = {};
  r.rfr = apres(t, "revenu fiscal de r[ée]f[ée]rence");
  r.parts = apres(t, "nombre de parts", 40);
  r.revenuImposable = apres(t, "revenu (?:net )?imposable");
  r.revenuBrutGlobal = apres(t, "revenu brut global");
  r.impotNet = apres(t, "imp[ôo]t sur le revenu net");
  r.annee = (t.match(/revenus (?:de )?(20\d{2})/i) || [])[1] || null;
  r.couple = /mari[ée]|pacs[ée]/i.test(t) ? true : /c[ée]libataire|divorc|veu[fv]/i.test(t) ? false : null;
  const salaires = [...t.matchAll(/salaires?[^0-9]{0,60}?(\d{1,3}(?:[  .]\d{3})+|\d{4,})/gi)].map((m) => num(m[1]));
  r.salaires = salaires.length ? Math.max(...salaires) : null;
  // Plafond épargne retraite : somme des montants « plafond pour les cotisations versées ».
  const per = t.match(/plafond[^.]{0,80}?(?:[ée]pargne retraite|cotisations vers[ée]es)(.{0,400})/i);
  if (per) {
    const nums = [...per[1].matchAll(/(\d{1,3}(?:[  .]\d{3})+|\d{4,})/g)].map((m) => num(m[1])).filter((n) => n >= 1000 && n < 100000 && (n < 2000 || n > 2100));
    r.plafondPER = nums.length ? nums.slice(0, 2).reduce((a, b) => a + b, 0) : null;
  } else r.plafondPER = null;
  if (r.parts && (r.parts > 20 || r.parts < 1)) r.parts = null;
  return r;
}

// --- Chargement des bibliothèques à la demande (CDN épinglé) ------------------
const libs = {};
function charger(src) {
  if (!libs[src]) libs[src] = new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => ko(new Error(`Chargement impossible : ${src}`));
    document.head.appendChild(s);
  });
  return libs[src];
}
const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const XLSX = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";

export async function texteDepuisPDF(file) {
  await charger(PDFJS);
  const lib = window.pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  let texte = "";
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const c = await page.getTextContent();
    let lastY = null;
    for (const it of c.items) {
      const y = it.transform[5];
      texte += lastY != null && Math.abs(y - lastY) > 2 ? "\n" : " ";
      texte += it.str;
      lastY = y;
    }
    texte += "\n";
  }
  return texte;
}

export async function lireFichierGrandLivre(file) {
  const nom = file.name.toLowerCase();
  if (/\.(xlsx|xls|ods)$/.test(nom)) {
    await charger(XLSX);
    const wb = window.XLSX.read(await file.arrayBuffer(), { type: "array" });
    let rows = [];
    for (const n of wb.SheetNames) rows = rows.concat(window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: "" }));
    return lireGrandLivreLignes(rows);
  }
  if (nom.endsWith(".pdf")) {
    throw new Error("Le grand livre en PDF n'est pas lisible de façon fiable : exportez-le en FEC (.txt), CSV ou Excel depuis votre logiciel comptable.");
  }
  const buf = await file.arrayBuffer();
  let texte = new TextDecoder("utf-8").decode(buf);
  if (texte.includes("�")) texte = new TextDecoder("windows-1252").decode(buf);
  return lireGrandLivreTexte(texte);
}
