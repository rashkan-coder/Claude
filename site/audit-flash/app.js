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
// Lien de prise de RDV : remplacer par l'événement dédié « Audit flash » une fois créé dans Calendly.
const CALENDLY_URL = 'https://calendly.com/rashan-kadioglu/diagnostic-strategique?back=1';
const WHATSAPP_URL = `https://wa.me/33759676870?text=${encodeURIComponent('Bonjour Rashan, je viens de faire l’audit flash de ma rémunération de dirigeant et je souhaite mettre en place mes optimisations.')}`;

function render(raw) {
  const r = auditer(raw);
  const s = r.saisie;
  const nbInactifs = r.lignes.filter((l) => l.statut === 'inactif').length;
  const date = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const formeLib = { sas: 'SAS / SASU — président assimilé salarié', sarl: 'SARL / EURL à l’IS — gérant majoritaire TNS', ei: 'EI / EURL à l’IR' }[s.forme];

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

    <section class="accompagnement">
      <img src="/images/rashan-kadioglu-transmission.jpg" alt="Rashan Kadioglu, Captain Invest">
      <div>
        <p class="eyebrow">Rashan Kadioglu · Captain Invest</p>
        <h2>Pour mettre en place vos optimisations</h2>
        <p>Échangeons 45 minutes sur votre situation&nbsp;: les leviers à activer en priorité, dans quel ordre et avec votre expert-comptable.</p>
        <div class="actions">
          <a class="button" href="${CALENDLY_URL}" target="_blank" rel="noopener noreferrer">Planifier un rendez-vous <span aria-hidden="true">→</span></a>
          <a class="button on-dark" href="${WHATSAPP_URL}" target="_blank" rel="noopener noreferrer">WhatsApp · 07 59 67 68 70</a>
        </div>
        <p class="contact-print">Rendez-vous : calendly.com/rashan-kadioglu · WhatsApp : 07 59 67 68 70</p>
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
