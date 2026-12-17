<p align="center">
  <b>English</b> ·
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.fr.md">Français</a> ·
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.de.md">Deutsch</a> ·
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.it.md">Italiano</a>
</p>

# n8n-nodes-altiusforms

[n8n](https://n8n.io) nodes for [AltiusForms](https://altiusforms.com): send every form answer to your other software (accounting, spreadsheets, e-mail, CRM…) without a developer.

![An expense report sent to Google Sheets, one row per expense](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/workflow-google-sheets.png)

## Requirements

- The **Connecté plan** on your AltiusForms instance. Without it the key still works, but it cannot read answers, PDFs or files, and the trigger cannot register.
- An **integration key**, created by an administrator of the instance in *API and integration → Integration keys*:
  - scope **Manage the integration** for the trigger (it registers and removes its address on the form); **Read only** is enough to read forms and answers;
  - tick **Internal forms too** for forms limited to signed-in people or groups;
  - the key acts for the person who created it: it sees the forms that person manages.
- For the trigger, an **n8n instance reachable from the internet**: n8n Cloud, or self-hosted n8n with a public https address (`WEBHOOK_URL`). AltiusForms never calls a local or private address.

![Integration keys in AltiusForms](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/integration-keys-en.png)

## Installation

In n8n: *Settings → Community nodes → Install*, package name `n8n-nodes-altiusforms`, then *Install*. The **AltiusForms** and **AltiusForms Trigger** nodes appear in the nodes panel. See the [n8n community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/).

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/nodes-panel.png" alt="The AltiusForms triggers and actions in the n8n nodes panel" width="380"></p>

## Credentials

Create an **AltiusForms API** credential:

| Field | Value |
| --- | --- |
| Instance URL | the address of your instance, e.g. `https://name.altiusforms.com` |
| Integration Key | the `afi_…` key (shown only once, when it is created) |

The credential test calls `GET /api/v1/integration/`. If it answers that the Connecté plan is missing, the key is valid but the instance does not have the plan.

## AltiusForms Trigger

Starts the workflow on each finished answer.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/trigger-node.png" alt="The AltiusForms Trigger settings" width="480"></p>

- **Form**: picked from the list, by its public address or by its token.
- **Events**: *New Answer* (a finished answer) and *Form Version Published* (a new version of the form was published: questions added, removed or changed — useful to keep a mapping up to date).
- **Options**:
  - *File Contents*: *Binary Data* (default: files ready to attach to an e-mail or upload, `file_0`, `file_1`…), *Base64 in JSON*, or *Address Only*;
  - *Max Size of Inline Files (MB)*: above this size (all files of an answer together, 10 MB by default), a file only comes with its address; read it with *Answer → Get File*. To go higher (50 at most), also raise `N8N_PAYLOAD_SIZE_MAX` in n8n: by default n8n refuses calls above 16 MB, and base64 makes files a third larger;
  - *Split Into Items By*: a repeatable section (for example the lines of an expense report). The workflow receives **one item per row**: `row`, `row_index`, `row_count`, the rest of the answer in `data`, the row's files in `files`, the other files (address only) in `answer_files`. An answer without rows still gives one item (`row: null`).

When the workflow is activated, the node registers its address on the form (`PUT …/webhook/`, format v2, random secret); when it is deactivated, it removes it (`DELETE …/webhook/`). The registration is visible in AltiusForms, *Studio → Automations*, with the call log and the *Send again* button.

Every call is checked: signature `X-AltiusForms-Signature: t=<unix time>,v1=HMAC_SHA256(secret, "<t>." + body)` and a time less than 5 minutes old; otherwise the node answers 401 and the workflow does not start. AltiusForms retries a call that got no answer or a temporary error (408, 425, 429, 5xx) after 1 min, 5 min, 30 min, 2 h, 6 h and 24 h; a retry keeps the same `delivery_id`, which helps to ignore duplicates.

Output (*New Answer*):

```json
{
  "event": "submission.created",
  "delivery_id": "6d0f2b8e-…",
  "form": { "token": "3f1c9a52-…", "slug": "expense-report", "name": "Expense report", "title": "Expense report", "version": 4 },
  "submission": { "id": 1234, "date_submitted": "2026-11-11T09:30:12+00:00", "form_version": 4 },
  "data": { "employee": "Muster", "expenses": [{ "date": "2026-11-03", "amount": 42.5, "receipt": "812" }] },
  "files": [{ "id": "812", "field": "receipt", "name": "ticket.jpg", "content_type": "image/jpeg", "url": "https://…/files/812/", "binary_property": "file_0" }]
}
```

## AltiusForms (actions)

| Resource | Operation | API address |
| --- | --- | --- |
| Form | Get Many | `GET /api/v1/integration/forms/` |
| Form | Get (with its questions: name, label, type, path in `data`) | `GET …/forms/<token>/` |
| Form | Get Version | `GET …/forms/<token>/versions/<n>/` |
| Answer | Get Many (since a date, every page read) | `GET …/forms/<token>/submissions/?payload=v2` |
| Answer | Get | `GET …/submissions/<id>/` |
| Answer | Get PDF (binary data) | `GET …/submissions/<id>/pdf/` |
| Answer | Get File (binary data) | `GET …/submissions/<id>/files/<file id>/` |
| Prefilled Link | Create | `POST …/forms/<token>/prefill/` |

*Get* and *Get Many* have the same *File Contents* and *Split Into Items By* options as the trigger. The lists of forms, repeatable sections and questions are loaded from the instance.

**Prefilled Link → Create** returns a personal link to the form with some answers already filled in, and optionally locked. It needs an AltiusForms version that has the `…/prefill/` address; on an older instance the node says that the instance must be updated. Body sent: `{"data": {…}, "email", "expires_at", "single_use", "locked"}`.

*Answer → Get Many*, split by the `expenses` section: one item per expense, with the rest of the answer in `data`.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/answers-output.png" alt="Answers read by the AltiusForms node, one item per expense" width="520"></p>

## Example workflows

**AltiusForms → e-mail with the PDF**

![New answer, its PDF, sent by e-mail](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/workflow-pdf-email.png)

1. *AltiusForms Trigger*: *New Answer*.
2. *AltiusForms*: *Answer → Get PDF*, Form = the same form, Answer ID = `{{ $json.submission.id }}`.
3. *Send Email* (or Gmail, Outlook): attachment `data`.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/action-node.png" alt="Answer → Get PDF" width="480"></p>

**AltiusForms → Google Sheets (one row per expense)**
1. *AltiusForms Trigger*: form "Expense report", *Split Into Items By*: `expenses`, *File Contents*: *Address Only*.
2. *Google Sheets → Append Row*: columns `Date` = `{{ $json.row.date }}`, `Amount` = `{{ $json.row.amount }}`, `Employee` = `{{ $json.data.employee }}`, `Answer` = `{{ $json.submission.id }}`.

**AltiusForms → bexio (one contact per request)**
1. *AltiusForms Trigger*: form "Quote request", event *New Answer*, *File Contents*: *Address Only*.
2. *HTTP Request*: `POST https://api.bexio.com/2.0/contact`, *Header Auth* credential `Authorization: Bearer <bexio token>`, JSON body:
   `{"contact_type_id": 2, "name_1": "{{ $json.data.last_name }}", "name_2": "{{ $json.data.first_name }}", "mail": "{{ $json.data.email }}", "user_id": 1, "owner_id": 1}`
   (the required fields are those of the bexio API documentation).

**Catch up on missed answers**: *Schedule Trigger* every night → *AltiusForms: Answer → Get Many*, filter *Submitted After* = `{{ $now.minus(1, 'day') }}`.

## Limits

- An instance accepts 120 calls per minute by default on the integration API; *Get Many* reads answers in pages of 200.
- The trigger is registered only while the workflow is active (or during *Listen for test event*).

## Resources

- [AltiusForms](https://altiusforms.com)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## Development

```bash
npm install
npm run build
npm run lint
npm test        # build, then node:test on dist/ (signature vectors made by the instance)
```

Releases: raise the version in `package.json`, add a line to `CHANGELOG.md`, push a tag `x.y.z`. The GitHub workflow `.github/workflows/publish.yml` then publishes to npm with provenance, which n8n requires for verified community nodes.

## License

[MIT](LICENSE.md)
