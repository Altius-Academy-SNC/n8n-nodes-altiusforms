# n8n-nodes-altiusforms

Nœuds [n8n](https://n8n.io) pour [AltiusForms](https://altiusforms.com) : chaque réponse à un formulaire part vers vos autres logiciels (comptabilité, tableur, messagerie, CRM…) sans développeur.

*English below.*

---

## Français

### Ce qu’il faut

- **L’offre « Connecté »** sur votre instance AltiusForms. Sans elle, la clé fonctionne mais ne lit ni les réponses, ni les PDF, ni les fichiers, et le déclencheur ne peut pas s’inscrire.
- **Une clé d’intégration**, créée par un administrateur de l’instance dans *API et intégration → Clés d’intégration* :
  - portée **« Gérer l’intégration »** pour le déclencheur (il inscrit et retire son adresse sur le formulaire) ; « Lecture seule » suffit pour lire formulaires et réponses ;
  - case **« Formulaires internes aussi »** pour les formulaires réservés aux personnes connectées ou à des groupes ;
  - la clé agit pour la personne qui l’a créée : elle voit les formulaires que cette personne gère.
- **Un n8n joignable depuis internet** pour le déclencheur : n8n Cloud, ou n8n auto-hébergé avec une adresse publique en https (`WEBHOOK_URL`). L’instance n’appelle jamais une adresse locale ou privée.

### Installation

Dans n8n : *Settings → Community nodes → Install*, nom du paquet : `n8n-nodes-altiusforms`, puis *Install*. Les nœuds **AltiusForms** et **AltiusForms Trigger** apparaissent dans le panneau des nœuds.

(Sur n8n Cloud, un nœud communautaire n’est proposé qu’une fois vérifié par n8n.)

### Identifiants

Créez un identifiant **AltiusForms API** :

| Champ | Valeur |
| --- | --- |
| Instance URL | l’adresse de votre instance, p. ex. `https://nom.altiusforms.com` |
| Integration Key | la clé `afi_…` (montrée une seule fois à sa création) |

Le test appelle `GET /api/v1/integration/`. S’il répond que l’offre « Connecté » manque, la clé est bonne mais l’instance n’a pas l’offre.

### AltiusForms Trigger

Démarre le flux à chaque réponse terminée.

- **Form** : choisi dans la liste, par son adresse publique ou par son jeton.
- **Events** : *New Answer* (une réponse terminée), *Form Version Published* (une nouvelle version publiée : questions ajoutées, retirées, modifiées — pour tenir un mappage à jour).
- **Options** :
  - *File Contents* : *Binary Data* (par défaut : les fichiers prêts à joindre à un courriel ou à téléverser, `file_0`, `file_1`…), *Base64 in JSON*, ou *Address Only* ;
  - *Max Size of Inline Files (MB)* : au-delà (tous les fichiers d’une réponse ensemble, 10 Mo par défaut), un fichier ne vient qu’avec son adresse ; on le lit avec *Answer → Get File*. Pour aller plus haut (50 au plus), relevez aussi `N8N_PAYLOAD_SIZE_MAX` dans n8n : par défaut, n8n refuse un appel de plus de 16 Mo, et le base64 grossit les fichiers d’un tiers ;
  - *Split Into Items By* : une section répétable (p. ex. les lignes d’une note de frais) ; le flux reçoit **un élément par ligne** : `row`, `row_index`, `row_count`, le reste de la réponse dans `data`, les fichiers de la ligne dans `files`, les autres fichiers (adresse seule) dans `answer_files`. Une réponse sans ligne donne quand même un élément (`row: null`).

À l’activation du flux, le nœud inscrit son adresse sur le formulaire (`PUT …/webhook/`, format v2, secret aléatoire) ; à la désactivation, il la retire (`DELETE …/webhook/`). L’inscription se voit dans AltiusForms, *Studio → Automatisations*, avec le journal des appels et le bouton « Renvoyer ».

Chaque appel est vérifié : signature `X-AltiusForms-Signature: t=<heure unix>,v1=HMAC_SHA256(secret, "<t>." + corps)` et heure à moins de 5 minutes ; sinon réponse 401 et le flux ne part pas. L’instance réessaie un appel resté sans réponse ou refusé par une erreur passagère (408, 425, 429, 5xx) après 1 min, 5 min, 30 min, 2 h, 6 h et 24 h ; un réessai garde le même `delivery_id`, utile pour ignorer un doublon.

Sortie (*New Answer*) :

```json
{
  "event": "submission.created",
  "delivery_id": "6d0f2b8e-…",
  "form": { "token": "3f1c9a52-…", "slug": "note-de-frais", "name": "Note de frais", "title": "Note de frais", "version": 4 },
  "submission": { "id": 1234, "date_submitted": "2026-11-11T09:30:12+00:00", "form_version": 4 },
  "data": { "collaborateur": "Muster", "depenses": [{ "date": "2026-11-03", "montant": 42.5, "justificatif": "812" }] },
  "files": [{ "id": "812", "field": "justificatif", "name": "ticket.jpg", "content_type": "image/jpeg", "url": "https://…/files/812/", "binary_property": "file_0" }]
}
```

### AltiusForms (actions)

| Ressource | Opération | Adresse de l’API |
| --- | --- | --- |
| Form | Get Many | `GET /api/v1/integration/forms/` |
| Form | Get (avec ses questions : nom, libellé, type, chemin dans `data`) | `GET …/forms/<jeton>/` |
| Form | Get Version | `GET …/forms/<jeton>/versions/<n>/` |
| Answer | Get Many (depuis une date, toutes les pages lues) | `GET …/forms/<jeton>/submissions/?payload=v2` |
| Answer | Get | `GET …/submissions/<id>/` |
| Answer | Get PDF (données binaires) | `GET …/submissions/<id>/pdf/` |
| Answer | Get File (données binaires) | `GET …/submissions/<id>/files/<id du fichier>/` |
| Prefilled Link | Create | `POST …/forms/<jeton>/prefill/` |

*Get* et *Get Many* ont les mêmes options *File Contents* et *Split Into Items By* que le déclencheur. Les listes de formulaires, de sections répétables et de questions se chargent depuis l’instance.

**Prefilled Link → Create** demande une version d’AltiusForms qui a l’adresse `…/prefill/` (liens pré-remplis) ; sur une instance plus ancienne, le nœud répond que l’instance doit être mise à jour. Corps envoyé : `{"data": {…}, "email", "expires_at", "single_use", "locked"}`.

Pas d’export Excel ici : l’API d’intégration n’en a pas (l’export Excel reste dans AltiusForms).

### Exemples

**AltiusForms → bexio (un contact par demande)**
1. *AltiusForms Trigger* : formulaire « Demande d’offre », événement *New Answer*, *File Contents* : *Address Only*.
2. *HTTP Request* : `POST https://api.bexio.com/2.0/contact`, identifiant *Header Auth* `Authorization: Bearer <jeton bexio>`, corps JSON :
   `{"contact_type_id": 2, "name_1": "{{ $json.data.nom }}", "name_2": "{{ $json.data.prenom }}", "mail": "{{ $json.data.email }}", "user_id": 1, "owner_id": 1}`
   (les champs exigés sont ceux de la documentation de l’API bexio).

**AltiusForms → Google Sheets (une ligne par dépense)**
1. *AltiusForms Trigger* : formulaire « Note de frais », *Split Into Items By* : `depenses`, *File Contents* : *Address Only*.
2. *Google Sheets → Append Row* : colonnes `Date` = `{{ $json.row.date }}`, `Montant` = `{{ $json.row.montant }}`, `Collaborateur` = `{{ $json.data.collaborateur }}`, `Réponse` = `{{ $json.submission.id }}`.

**AltiusForms → courriel avec le PDF**
1. *AltiusForms Trigger* : *New Answer*.
2. *AltiusForms* : *Answer → Get PDF*, Form = le même, Answer ID = `{{ $json.submission.id }}`.
3. *Send Email* (ou Gmail, Outlook) : pièce jointe `data`.

**Rattraper des réponses manquées** : *Schedule Trigger* chaque nuit → *AltiusForms : Answer → Get Many*, filtre *Submitted After* = `{{ $now.minus(1, 'day') }}`.

### Limites

- L’instance accepte 120 appels par minute et par défaut sur l’API d’intégration ; *Get Many* lit les réponses par pages de 200.
- Le déclencheur n’est inscrit que pendant que le flux est actif (ou pendant « Listen for test event »).

---

## English

n8n nodes for AltiusForms: send every form answer to your other software without a developer.

### Requirements

- The **« Connecté » plan** on your AltiusForms instance (without it the key works, but answers, PDFs, files and the trigger are not available).
- An **integration key**, created by an administrator of the instance in *API and integration → Integration keys*: scope **« Manage the integration »** for the trigger (it registers and removes its address on the form), « Read only » is enough to read; tick **« Internal forms too »** for forms limited to signed-in people or groups. The key acts for its creator and sees the forms that person manages.
- For the trigger, an **n8n reachable from the internet** (n8n Cloud, or self-hosted with a public https `WEBHOOK_URL`): the instance never calls a local or private address.

### Install

In n8n: *Settings → Community nodes → Install*, package `n8n-nodes-altiusforms`. (On n8n Cloud, community nodes are offered once n8n has verified them.)

### Credentials

**AltiusForms API**: *Instance URL* (e.g. `https://name.altiusforms.com`) and *Integration Key* (`afi_…`). The test calls `GET /api/v1/integration/` and says so when the « Connecté » plan is missing.

### AltiusForms Trigger

Starts the workflow on each finished answer (*New Answer*) and, if chosen, when a new version of the form is published (*Form Version Published*). On activation it registers its address on the form (`PUT …/webhook/`, format v2, random secret); on deactivation it removes it (`DELETE …/webhook/`). Every call is checked: `X-AltiusForms-Signature: t=<unix time>,v1=HMAC_SHA256(secret, "<t>." + body)`, at most 5 minutes old, else 401. Options: *File Contents* (binary data by default, base64 in JSON, or address only), *Max Size of Inline Files (MB)* (10 by default: n8n refuses bodies above 16 MB unless `N8N_PAYLOAD_SIZE_MAX` is raised, and base64 adds a third), *Split Into Items By* a repeatable section (one item per row: `row`, `row_index`, `row_count`, the rest of the answer in `data`, the row's files in `files`, the other files by address in `answer_files`; an answer without rows still gives one item). A retried call keeps its `delivery_id`.

### AltiusForms

Form: Get Many, Get (with its questions), Get Version. Answer: Get Many (since a date, every page), Get, Get PDF, Get File (binary). Prefilled Link: Create — needs an AltiusForms version that has the `…/prefill/` address. No Excel export: the integration API has none.

### Examples

- **bexio**: Trigger → HTTP Request `POST https://api.bexio.com/2.0/contact` (Header Auth `Authorization: Bearer <bexio token>`) mapping `{{ $json.data.… }}`.
- **Google Sheets**: Trigger with *Split Into Items By* `depenses` → *Append Row* with `{{ $json.row.montant }}`, `{{ $json.data.collaborateur }}`.
- **E-mail with the PDF**: Trigger → *Answer → Get PDF* (Answer ID `{{ $json.submission.id }}`) → *Send Email* with attachment `data`.

### Limits

120 calls per minute per instance by default on the integration API; *Get Many* reads pages of 200.

---

## Development

```bash
npm install
npm run build
npm run lint
npm test        # build, then node:test on dist/ (signature vectors made by the instance)
```

Publishing goes through `npm run release` (see `.github/workflows/publish.yml`): n8n only verifies community nodes published from GitHub Actions with npm provenance.

License: MIT.
