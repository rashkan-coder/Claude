// Interface — Audit flash rémunération dirigeant.
// Lit le formulaire, appelle le moteur, affiche le diagnostic. Aucune donnée
// n'est envoyée ni stockée (pas de fetch, pas de localStorage).
import { PARAMS } from './params.js';
import { auditer, fmt } from './engine.js';

const $ = (sel, root = document) => root.querySelector(sel);
const form = $('#audit-form');
const results = $('#results');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => `${(x * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;

document.querySelectorAll('[data-annee]').forEach((el) => { el.textContent = PARAMS.annee; });

// --- Dispositifs (oui / non / je ne sais pas) ------------------------------
const LISTE = [
  ['pee', 'Plan d’épargne entreprise', ''],
  ['pereco', 'PERECO / PER collectif', ''],
  ['interessement', 'Intéressement', 'Accord ou décision unilatérale'],
  ['participation', 'Participation', 'Obligatoire dès 50 salariés'],
  ['per', 'PER individuel / contrat Madelin', 'Au nom du dirigeant'],
];
const seg = (name, nom, options) => `
    <div class="seg" role="radiogroup" aria-label="${nom}">
      ${options.map(([v, lib, coche]) => `<label><input type="radio" name="${name}" value="${v}"${coche ? ' checked' : ''}><span>${lib}</span></label>`).join('')}
    </div>`;
$('#dispositifs').innerHTML = LISTE.map(([id, nom, aide]) => `
  <div class="disp-row">
    <div><strong>${nom}</strong>${aide ? `<small>${aide}</small>` : ''}</div>
    ${seg(`d-${id}`, nom, [['oui', 'Oui'], ['non', 'Non'], ['nsp', 'Ne sait pas', true]])}
  </div>`).join('') + `
  <div class="disp-row" data-societe>
    <div><strong>Compte courant d’associé créditeur ?</strong></div>
    ${seg('cca', 'Compte courant d’associé', [['non', 'Non', true], ['oui', 'Oui'], ['remunere', 'Oui, rémunéré']])}
    <div class="money disp-extra" id="bloc-cca"><input id="ccaMontant" name="ccaMontant" inputmode="numeric" placeholder="Montant, ex. 50 000" aria-label="Montant du compte courant"><span>€</span></div>
  </div>
  <div class="disp-row" data-societe>
    <div><strong>Vous travaillez en partie depuis chez vous ?</strong><small>Loyer facturé à la société ?</small></div>
    ${seg('domicile', 'Bureau à domicile', [['non', 'Non', true], ['sans_loyer', 'Oui, sans loyer'], ['avec_loyer', 'Oui, avec loyer']])}
  </div>`;

// --- Champs dépendants de la forme juridique et de l'effectif ---------------
function majChamps() {
  const forme = form.forme.value;
  const effectif = form.effectif.value;
  $('#bloc-remuneration').hidden = forme === 'ei';
  $('#bloc-capital').hidden = forme !== 'sarl';
  $('#bloc-masse').hidden = effectif === '0';
  document.querySelectorAll('[data-societe]').forEach((el) => { el.hidden = forme === 'ei'; });
  $('#bloc-cca').hidden = form.cca.value !== 'oui';
  $('#label-remuneration').textContent = forme === 'sas' ? 'Rémunération brute annuelle' : 'Rémunération annuelle (hors cotisations)';
  $('#hint-remuneration').textContent = forme === 'sas'
    ? 'Salaire brut versé au président sur l’année.'
    : 'Rémunération de gérance nette de cotisations sociales, avant IR.';
  $('#hint-resultat').textContent = forme === 'ei'
    ? 'Bénéfice imposable de l’entreprise (revenu du dirigeant).'
    : 'Après rémunération du dirigeant, avant IS.';
}
form.addEventListener('change', majChamps);
majChamps();

// Format « 120 000 » à la sortie du champ.
form.querySelectorAll('.money input').forEach((input) => {
  input.addEventListener('blur', () => {
    const n = Number(input.value.replace(/[\s  €]/g, '').replace(',', '.'));
    if (input.value.trim() && Number.isFinite(n)) input.value = Math.round(n).toLocaleString('fr-FR');
  });
});

function lireFormulaire() {
  const fd = new FormData(form);
  const val = (k) => (fd.get(k) ?? '').toString().replace(/[\s  €]/g, '');
  const dispositifs = {};
  for (const [id] of LISTE) dispositifs[id] = fd.get(`d-${id}`);
  return {
    client: (fd.get('client') || '').toString().trim(),
    forme: fd.get('forme'),
    resultatFiscal: val('resultatFiscal'),
    remuneration: val('remuneration'),
    dividendes: val('dividendes'),
    capitalCCA: val('capitalCCA'),
    effectif: fd.get('effectif'),
    masseSalariale: fd.get('effectif') === '0' ? '0' : val('masseSalariale'),
    parts: fd.get('parts'),
    autresRevenus: val('autresRevenus'),
    secteur: fd.get('secteur'),
    exercice: fd.get('exercice'),
    cca: fd.get('cca'),
    ccaMontant: val('ccaMontant'),
    domicile: fd.get('domicile'),
    dispositifs,
  };
}

function valider(raw) {
  const nombre = (v) => v === '' || Number.isFinite(Number(v.replace(',', '.')));
  if (raw.resultatFiscal === '') return 'Indiquez le résultat fiscal N-1.';
  for (const k of ['resultatFiscal', 'remuneration', 'dividendes', 'capitalCCA', 'masseSalariale', 'autresRevenus', 'ccaMontant']) {
    if (!nombre(raw[k])) return 'Un montant saisi n’est pas un nombre.';
  }
  if (raw.forme !== 'ei' && raw.remuneration === '' && raw.dividendes === '') {
    return 'Indiquez la rémunération du dirigeant (0 si aucune).';
  }
  return '';
}

// --- Rendu ------------------------------------------------------------------
const LIB_STATUT = { actif: 'En place', inactif: 'Non activé', inconnu: 'Non évalué' };
const LIB_PRIO = { urgent: 'Urgent', recommande: 'Recommandé', optionnel: 'Optionnel' };

function ligneHTML(l) {
  let montant;
  if (l.statut === 'actif') montant = `<b>✓</b><small>${LIB_STATUT.actif}</small>`;
  else if (l.statut === 'inactif' && l.obligation) montant = '<b>!</b><small>Obligation</small>';
  else if (l.statut === 'inactif') montant = `<b>+${fmt(l.gain)}</b><small>par an</small>`;
  else montant = `<b>${l.potentiel ? `≤ ${fmt(l.potentiel)}` : '—'}</b><small>${LIB_STATUT.inconnu}</small>`;
  const prio = l.priorite && l.statut === 'inactif' ? `<span class="tag ${l.priorite}">${LIB_PRIO[l.priorite]}</span>` : '';
  const hors = l.statut === 'inactif' && !l.inclusTotal && !l.obligation ? '<span class="tag hors">Alternative, hors total</span>' : '';
  return `
  <div class="row ${l.statut}">
    <span class="bar" aria-hidden="true"></span>
    <div>
      <span class="fam">${l.famille}</span>
      <h3>${l.nom}${prio}${hors}</h3>
      <p>${esc(l.detail)}</p>
      <p class="regle">${esc(l.regle)}</p>
    </div>
    <div class="amount">${montant}</div>
  </div>`;
}

function render(raw) {
  const r = auditer(raw);
  const s = r.saisie;
  const lignes = [...r.lignes].sort((a, b) => {
    const ordre = { inactif: 0, inconnu: 1, actif: 2 };
    return ordre[a.statut] - ordre[b.statut] || b.gain - a.gain;
  });
  const nbInactifs = r.lignes.filter((l) => l.statut === 'inactif').length;
  const date = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const formeLib = { sas: 'SAS / SASU — président assimilé salarié', sarl: 'SARL / EURL à l’IS — gérant majoritaire TNS', ei: 'EI / EURL à l’IR' }[s.forme];

  const recos = r.recommandations.length
    ? `<div class="recos">${r.recommandations.map((l, i) => `
        <article class="reco">
          <span class="n">Action ${i + 1}${l.priorite ? ` · ${LIB_PRIO[l.priorite]}` : ''}</span>
          <h3>${l.nom}</h3>
          <p class="g">${l.obligation ? 'Mise en conformité' : `+${fmt(l.gain)} / an`}</p>
          <p>${esc(l.action || l.detail)}</p>
        </article>`).join('')}</div>`
    : '<p class="empty">Aucun levier chiffrable avec les données saisies. Les lignes grises indiquent ce qu’il faut compléter ou vérifier.</p>';

  const roi = r.total > 0
    ? `<p class="roi">Le gain estimé représente ${r.multipleMission.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} fois le coût de la mission dès la première année.</p>`
    : '';
  const sujet = encodeURIComponent(`Mission ${r.offre.nom}`);

  results.innerHTML = `
    <div class="print-head">
      <div><strong>Diagnostic flash — ${esc(raw.client) || 'Rémunération du dirigeant'}</strong><br>${formeLib}${s.secteur ? ` · ${esc(s.secteur)}` : ''}</div>
      <div style="text-align:right">${date}<br>Paramètres ${PARAMS.annee}</div>
    </div>

    <section class="score">
      <div>
        <p class="eyebrow">${esc(raw.client) || 'Diagnostic flash'}</p>
        <h2>Ce que vous laissez sur la table</h2>
        <p class="big">${fmt(r.total)}<span style="font-size:.4em;color:#eadcef"> / an</span></p>
        <p class="sub">${nbInactifs ? `${nbInactifs} levier${nbInactifs > 1 ? 's' : ''} non activé${nbInactifs > 1 ? 's' : ''}` : 'Aucun levier non activé identifié'}${r.potentielNonEvalue ? ` · jusqu’à ${fmt(r.potentielNonEvalue)} de plus à confirmer` : ''}</p>
      </div>
      <div class="kpis">
        <div class="kpi"><b>${r.pourcentage !== null ? `+${pct(r.pourcentage)}` : '—'}</b><span>du revenu disponible actuel du dirigeant (${fmt(r.revenuActuel)} après impôts)</span></div>
        <div class="kpi"><b>${pct(r.tmi)}</b><span>tranche marginale d’imposition estimée du foyer</span></div>
      </div>
    </section>

    <section class="block">
      <h2>Synthèse par dispositif</h2>
      <p class="intro">Gain annuel estimé : économie de charges, d’IS ou d’IR par rapport au même net versé en salaire.</p>
      <div class="legend">
        <span><i style="background:var(--ok)"></i>En place</span>
        <span><i style="background:var(--ko)"></i>Non activé, gain chiffré</span>
        <span><i style="background:#b9b0bc"></i>Non évalué — donnée manquante ou à vérifier</span>
      </div>
      <div class="table">${lignes.map(ligneHTML).join('')}</div>
    </section>

    <section class="block">
      <h2>Les 3 actions prioritaires</h2>
      <p class="intro">Classées par impact annuel.</p>
      ${recos}
    </section>

    <section class="cta">
      <p class="eyebrow">Pour aller plus loin</p>
      <h2>Mission ${r.offre.nom}</h2>
      <p class="price">${fmt(r.offre.prixHT).replace('€', '€ HT')} · ${r.offre.delaiJours} jours</p>
      <p>Un plan écrit et chiffré, prêt à signer&nbsp;: rémunération, épargne salariale, retraite, mis en place avec votre expert-comptable.</p>
      ${roi}
      <div class="actions">
        <a class="button" href="https://calendly.com/rashan-kadioglu/diagnostic-strategique?back=1" target="_blank" rel="noopener">Planifier un échange <span aria-hidden="true">→</span></a>
        <a class="button on-dark" href="mailto:rashan@captain-invest.com?subject=${sujet}">rashan@captain-invest.com</a>
      </div>
      <p class="contact-print">Contact : Rashan Kadioglu · rashan@captain-invest.com</p>
    </section>

    <section class="block">
      <div class="hypotheses">
        <strong>Hypothèses du calcul</strong>
        <ul>
          <li>Barème IR ${PARAMS.annee}, PASS ${fmt(PARAMS.pass)}, IS 15 % jusqu’à ${fmt(PARAMS.is.seuilReduit)} puis 25 %, PFU ${pct(PARAMS.pfu.ir + PARAMS.pfu.ps)}.</li>
          <li>Cotisations moyennes : président de SAS ${pct(PARAMS.assimileSalarie.tauxPatronal)} patronales et ${pct(PARAMS.assimileSalarie.tauxSalarial)} salariales du brut ; TNS ${pct(PARAMS.tns.tauxCotisations)} de la rémunération nette. Les taux réels varient selon le niveau de revenu et la caisse.</li>
          <li>Épargne salariale : sommes placées sur le plan (exonérées d’IR, bloquées), CSG/CRDS ${pct(PARAMS.csgCrdsEpargneSalariale)}, forfait social selon l’effectif. Le gain compare le coût du dispositif à celui d’une hausse de salaire laissant le même net après IR.</li>
          <li>Intéressement : enveloppe ≤ 20 % de la masse salariale et ≤ 30 % du résultat, répartie au prorata des rémunérations ; la part des salariés n’est pas déduite du gain.</li>
          <li>Mix salaire / dividendes : bénéfice mis en réserve inchangé, rémunération conservée ≥ 1 PASS. Statut social et mix sont deux alternatives : seul le plus élevé entre dans le total.</li>
          <li>Compte courant et loyer du bureau : comparés à la même somme distribuée en dividendes. Taux d’intérêt maximal déductible ${pct(PARAMS.tauxInteretsCCA)} ; loyer de ${fmt(PARAMS.loyerDomicile.loyerAnnuelHypothese / 12)}/mois par défaut, en micro-foncier (prélèvements sociaux ${pct(PARAMS.loyerDomicile.psRevenusFonciers)}).</li>
          <li>Les gains sont estimés dispositif par dispositif et ne s’additionnent pas exactement (effets croisés sur la TMI). Quotient familial non plafonné.</li>
        </ul>
      </div>
    </section>

    <div class="result-actions">
      <button class="button" type="button" id="btn-pdf">Télécharger le diagnostic (PDF)</button>
      <button class="button ghost" type="button" id="btn-edit">Modifier les données</button>
    </div>`;

  results.hidden = false;
  $('#btn-pdf').addEventListener('click', () => {
    const titre = document.title;
    document.title = `Diagnostic flash${raw.client ? ` - ${raw.client}` : ''}`;
    window.print();
    document.title = titre;
  });
  $('#btn-edit').addEventListener('click', () => form.scrollIntoView({ behavior: 'smooth' }));
  results.scrollIntoView({ behavior: 'smooth' });
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const raw = lireFormulaire();
  const err = valider(raw);
  $('#form-error').textContent = err;
  if (err) return;
  render(raw);
});

form.addEventListener('reset', () => {
  setTimeout(() => { majChamps(); results.hidden = true; results.innerHTML = ''; $('#form-error').textContent = ''; }, 0);
});
