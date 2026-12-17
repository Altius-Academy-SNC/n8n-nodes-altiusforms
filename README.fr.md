<p align="center">
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.md">English</a> ·
  <b>Français</b> ·
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.de.md">Deutsch</a> ·
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.it.md">Italiano</a>
</p>

# n8n-nodes-altiusforms

Nœuds [n8n](https://n8n.io) pour [AltiusForms](https://altiusforms.com) : chaque réponse à un formulaire part vers vos autres logiciels (comptabilité, tableur, messagerie, CRM…) sans développeur.

![Une note de frais envoyée dans Google Sheets, une ligne par dépense](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/workflow-google-sheets.png)

*Les écrans de n8n sont en anglais : c'est la langue de n8n. Les noms des réglages sont donc écrits tels qu'ils y apparaissent.*

## Ce qu'il faut

- **L'offre Connecté** sur votre instance AltiusForms. Sans elle, la clé fonctionne, mais elle ne lit ni les réponses, ni les PDF, ni les fichiers, et le déclencheur ne peut pas s'inscrire.
- **Une clé d'intégration**, créée par un administrateur de l'instance dans *API et intégration → Clés d'intégration* :
  - portée **Gérer l'intégration** pour le déclencheur (il inscrit et retire son adresse sur le formulaire) ; **Lecture seule** suffit pour lire formulaires et réponses ;
  - cochez **Formulaires internes aussi** pour les formulaires réservés aux personnes connectées ou à des groupes ;
  - la clé agit pour la personne qui l'a créée : elle voit les formulaires que cette personne gère.
- Pour le déclencheur, **un n8n joignable depuis internet** : n8n Cloud, ou n8n auto-hébergé avec une adresse publique en https (`WEBHOOK_URL`). AltiusForms n'appelle jamais une adresse locale ou privée.

![Les clés d'intégration dans AltiusForms](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/integration-keys-fr.png)

## Installation

Dans n8n : *Settings → Community nodes → Install*, nom du paquet `n8n-nodes-altiusforms`, puis *Install*. Les nœuds **AltiusForms** et **AltiusForms Trigger** apparaissent dans le panneau des nœuds. Voir le [guide d'installation des nœuds communautaires](https://docs.n8n.io/integrations/community-nodes/installation/) de n8n.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/nodes-panel.png" alt="Les déclencheurs et actions AltiusForms dans le panneau des nœuds de n8n" width="380"></p>

## Identifiants

Créez un identifiant **AltiusForms API** :

| Champ | Valeur |
| --- | --- |
| Instance URL | l'adresse de votre instance, p. ex. `https://nom.altiusforms.com` |
| Integration Key | la clé `afi_…` (montrée une seule fois, à sa création) |

Le test appelle `GET /api/v1/integration/`. S'il répond que l'offre Connecté manque, la clé est bonne mais l'instance n'a pas l'offre.

## AltiusForms Trigger

Démarre le flux à chaque réponse terminée.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/trigger-node.png" alt="Les réglages du déclencheur AltiusForms" width="480"></p>

- **Form** : choisi dans la liste, par son adresse publique ou par son jeton.
- **Events** : *New Answer* (une réponse terminée) et *Form Version Published* (une nouvelle version du formulaire est publiée : questions ajoutées, retirées ou modifiées — utile pour tenir un mappage à jour).
- **Options** :
  - *File Contents* : *Binary Data* (par défaut : les fichiers prêts à joindre à un e-mail ou à téléverser, `file_0`, `file_1`…), *Base64 in JSON* ou *Address Only* ;
  - *Max Size of Inline Files (MB)* : au-delà (tous les fichiers d'une réponse ensemble, 10 Mo par défaut), un fichier ne vient qu'avec son adresse ; on le lit avec *Answer → Get File*. Pour aller plus haut (50 au plus), relevez aussi `N8N_PAYLOAD_SIZE_MAX` dans n8n : par défaut, n8n refuse un appel de plus de 16 Mo, et le base64 grossit les fichiers d'un tiers ;
  - *Split Into Items By* : une section répétable (p. ex. les lignes d'une note de frais). Le flux reçoit **un élément par ligne** : `row`, `row_index`, `row_count`, le reste de la réponse dans `data`, les fichiers de la ligne dans `files`, les autres fichiers (adresse seule) dans `answer_files`. Une réponse sans ligne donne quand même un élément (`row: null`).

À l'activation du flux, le nœud inscrit son adresse sur le formulaire (`PUT …/webhook/`, format v2, secret aléatoire) ; à la désactivation, il la retire (`DELETE …/webhook/`). L'inscription se voit dans AltiusForms, *Studio → Automatisations*, avec le journal des appels et le bouton « Renvoyer ».

Chaque appel est vérifié : signature `X-AltiusForms-Signature: t=<heure unix>,v1=HMAC_SHA256(secret, "<t>." + corps)` et heure de moins de 5 minutes ; sinon le nœud répond 401 et le flux ne part pas. AltiusForms réessaie un appel resté sans réponse ou refusé par une erreur passagère (408, 425, 429, 5xx) après 1 min, 5 min, 30 min, 2 h, 6 h et 24 h ; un réessai garde le même `delivery_id`, utile pour ignorer un doublon.

Sortie (*New Answer*) :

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

## AltiusForms (actions)

| Ressource | Opération | Adresse de l'API |
| --- | --- | --- |
| Form | Get Many | `GET /api/v1/integration/forms/` |
| Form | Get (avec ses questions : nom, libellé, type, chemin dans `data`) | `GET …/forms/<jeton>/` |
| Form | Get Version | `GET …/forms/<jeton>/versions/<n>/` |
| Answer | Get Many (depuis une date, toutes les pages lues) | `GET …/forms/<jeton>/submissions/?payload=v2` |
| Answer | Get | `GET …/submissions/<id>/` |
| Answer | Get PDF (données binaires) | `GET …/submissions/<id>/pdf/` |
| Answer | Get File (données binaires) | `GET …/submissions/<id>/files/<id du fichier>/` |
| Prefilled Link | Create | `POST …/forms/<jeton>/prefill/` |

*Get* et *Get Many* ont les mêmes options *File Contents* et *Split Into Items By* que le déclencheur. Les listes de formulaires, de sections répétables et de questions se chargent depuis l'instance.

**Prefilled Link → Create** donne un lien personnel vers le formulaire, avec des réponses déjà remplies, et au besoin verrouillées. Il faut une version d'AltiusForms qui a l'adresse `…/prefill/` ; sur une instance plus ancienne, le nœud répond que l'instance doit être mise à jour. Corps envoyé : `{"data": {…}, "email", "expires_at", "single_use", "locked"}`.

*Answer → Get Many*, découpé par la section `expenses` : un élément par dépense, le reste de la réponse dans `data`.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/answers-output.png" alt="Les réponses lues par le nœud AltiusForms, un élément par dépense" width="520"></p>

## Exemples de flux

**AltiusForms → e-mail avec le PDF**

![Nouvelle réponse, son PDF, envoyé par e-mail](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/workflow-pdf-email.png)

1. *AltiusForms Trigger* : *New Answer*.
2. *AltiusForms* : *Answer → Get PDF*, Form = le même formulaire, Answer ID = `{{ $json.submission.id }}`.
3. *Send Email* (ou Gmail, Outlook) : pièce jointe `data`.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/action-node.png" alt="Answer → Get PDF" width="480"></p>

**AltiusForms → Google Sheets (une ligne par dépense)**
1. *AltiusForms Trigger* : formulaire « Note de frais », *Split Into Items By* : `depenses`, *File Contents* : *Address Only*.
2. *Google Sheets → Append Row* : colonnes `Date` = `{{ $json.row.date }}`, `Montant` = `{{ $json.row.montant }}`, `Collaborateur` = `{{ $json.data.collaborateur }}`, `Réponse` = `{{ $json.submission.id }}`.

**AltiusForms → bexio (un contact par demande)**
1. *AltiusForms Trigger* : formulaire « Demande d'offre », événement *New Answer*, *File Contents* : *Address Only*.
2. *HTTP Request* : `POST https://api.bexio.com/2.0/contact`, identifiant *Header Auth* `Authorization: Bearer <jeton bexio>`, corps JSON :
   `{"contact_type_id": 2, "name_1": "{{ $json.data.nom }}", "name_2": "{{ $json.data.prenom }}", "mail": "{{ $json.data.email }}", "user_id": 1, "owner_id": 1}`
   (les champs exigés sont ceux de la documentation de l'API bexio).

**Rattraper des réponses manquées** : *Schedule Trigger* chaque nuit → *AltiusForms : Answer → Get Many*, filtre *Submitted After* = `{{ $now.minus(1, 'day') }}`.

## Limites

- Une instance accepte par défaut 120 appels par minute sur l'API d'intégration ; *Get Many* lit les réponses par pages de 200.
- Le déclencheur n'est inscrit que pendant que le flux est actif (ou pendant *Listen for test event*).

## Liens

- [AltiusForms](https://altiusforms.com)
- [Documentation des nœuds communautaires de n8n](https://docs.n8n.io/integrations/#community-nodes)

## Licence

[MIT](LICENSE.md)
