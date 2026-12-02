# Audit flash — architecture suggérée pour le mode 2 (upload fichier comptable)

Statut : proposition, non développée. La V1 (mode 1, formulaire) est en ligne.

## Principe directeur

Le mode 2 **pré-remplit le formulaire du mode 1** ; il ne crée pas un second
moteur. L'EC relit et corrige les champs extraits, puis lance le même
`auditer()` (`engine.js`). Conséquence : une extraction ratée ne produit jamais
un chiffre faux silencieusement, elle laisse un champ vide (→ ligne grise).

```
fichier ──► détection du format ──► extracteur ──► { champ: valeur, source, confiance }
                                                         │
                                       formulaire pré-rempli (badge « extrait de 2033-D l.xxx »)
                                                         │
                                              relecture EC ──► auditer() ──► diagnostic
```

## Contrainte « aucune donnée stockée »

Tout le parsing se fait **dans le navigateur** (aucun envoi serveur), comme le
calcul. Bibliothèques chargées à la demande, uniquement si l'utilisateur choisit
l'upload :

| Format | Bibliothèque (navigateur) | Remarque |
|---|---|---|
| CSV / FEC | parsing natif (`TextDecoder` + split) | gérer `;`/`\t`, encodage Windows-1252 |
| Excel | SheetJS (`xlsx`) | lecture seule |
| PDF texte (liasse générée par logiciel) | pdf.js | extraction texte + positions |
| PDF scanné | **hors périmètre** | OCR navigateur trop lent/peu fiable ; demander un export |

## Extracteurs, par ordre de fiabilité

1. **FEC (fichier des écritures comptables)** — format normé (art. A47 A-1 LPF),
   exporté par tous les logiciels. Le plus fiable : somme des soldes par compte.
   - `641*` rémunérations du personnel ; `6411` salaires ; `644` rémunération
     du travail de l'exploitant (TNS) ; `645*` charges sociales ;
     `648` autres charges de personnel.
   - Rémunération dirigeant : `644` (TNS) ou sous-compte de `641` dédié au
     mandataire (à faire désigner par l'EC : liste des sous-comptes `641*`).
   - Dispositifs : présence d'écritures sur `6414` (intéressement),
     `691` (participation), comptes de charges d'abondement (souvent `6476`/`6478`
     selon plan de comptes du cabinet → table de correspondance paramétrable),
     `6451`/`6458` (forfait social). Absence d'écriture = « non » probable, à
     confirmer (on propose « non », jamais « oui » par défaut).
2. **Grand livre CSV/Excel** — même logique que le FEC mais colonnes variables :
   écran de mapping des colonnes (n° compte, débit, crédit) mémorisé en
   session uniquement.
3. **Liasse 2033 (régime simplifié) / 2065 + 2050-2059 (réel normal), PDF texte**
   — lecture par libellé de ligne/case, pas par position absolue (les mises en
   page varient selon l'éditeur) :
   - résultat fiscal : 2033-B case 370/372 (bénéfice/déficit) ou 2058-A
     ligne XN/XO ;
   - charges de personnel : 2033-B (salaires 220, charges sociales 226/228)
     ou 2052 (FY, FZ) ;
   - effectif : 2033-D / 2058-C selon millésime.
   Les numéros de cases changent parfois d'un millésime à l'autre : les garder
   dans un fichier `mapping-liasse-2026.js`, à côté de `params.js`.

## Découpage des fichiers proposé

```
audit-flash/
  import/
    detect.js          // format → extracteur
    fec.js             // FEC / grand livre normalisé
    tableur.js         // Excel/CSV + mapping colonnes
    liasse-pdf.js      // 2033 / 2065 via pdf.js
    mapping-comptes.js // comptes → champs (paramétrable par cabinet)
    mapping-liasse-2026.js
  tests/import/*.test.mjs   // fichiers anonymisés de référence
```

Chaque extracteur renvoie `{ champs: {...}, traces: [{champ, valeur, source, confiance}] }`.
L'interface affiche la trace (« 6414 : 18 200 € ») pour que l'EC valide en un coup d'œil.

## Points à trancher avant développement

- Obtenir 3–5 jeux anonymisés réels (FEC + liasse) de cabinets partenaires pour les tests.
- Plan de comptes des cabinets Dream Biig Partners : sous-comptes utilisés pour
  le dirigeant et l'abondement.
- Le mode 3 (API Pennylane / ACD / Cegid) réutilisera la même sortie
  `{ champs, traces }` : seul l'extracteur change.
