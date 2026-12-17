<p align="center">
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.md">English</a> ·
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.fr.md">Français</a> ·
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.de.md">Deutsch</a> ·
  <b>Italiano</b>
</p>

# n8n-nodes-altiusforms

Nodi [n8n](https://n8n.io) per [AltiusForms](https://altiusforms.com): ogni risposta a un modulo arriva agli altri Suoi programmi (contabilità, fogli di calcolo, e-mail, CRM…), senza sviluppatori.

![Una nota spese inviata a Google Sheets, una riga per spesa](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/workflow-google-sheets.png)

*L'interfaccia di n8n è in inglese. I nomi delle impostazioni sono quindi scritti come vi compaiono.*

## Cosa serve

- **L'offerta Connecté** sulla Sua istanza AltiusForms. Senza di essa la chiave funziona, ma non legge né le risposte, né i PDF, né i file, e il trigger non può registrarsi.
- **Una chiave d'integrazione**, creata da un amministratore dell'istanza in *API e integrazione → Chiavi d'integrazione*:
  - ambito **Gestire l'integrazione** per il trigger (registra e ritira il proprio indirizzo sul modulo); **Sola lettura** basta per leggere moduli e risposte;
  - selezioni **Anche i moduli interni** per i moduli riservati alle persone connesse o a gruppi;
  - la chiave agisce per la persona che l'ha creata: vede i moduli che questa persona gestisce.
- Per il trigger, **un n8n raggiungibile da internet**: n8n Cloud, oppure un n8n installato in proprio con un indirizzo pubblico in https (`WEBHOOK_URL`). AltiusForms non chiama mai un indirizzo locale o privato.

![Le chiavi d'integrazione in AltiusForms](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/integration-keys-it.png)

## Installazione

In n8n: *Settings → Community nodes → Install*, nome del pacchetto `n8n-nodes-altiusforms`, poi *Install*. I nodi **AltiusForms** e **AltiusForms Trigger** compaiono nel pannello dei nodi. Veda la [guida all'installazione dei nodi della community](https://docs.n8n.io/integrations/community-nodes/installation/) di n8n.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/nodes-panel.png" alt="I trigger e le azioni di AltiusForms nel pannello dei nodi di n8n" width="380"></p>

## Credenziali

Crei delle credenziali **AltiusForms API**:

| Campo | Valore |
| --- | --- |
| Instance URL | l'indirizzo della Sua istanza, p. es. `https://nome.altiusforms.com` |
| Integration Key | la chiave `afi_…` (mostrata una sola volta, alla creazione) |

Il test chiama `GET /api/v1/integration/`. Se risponde che manca l'offerta Connecté, la chiave è valida ma l'istanza non ha l'offerta.

## AltiusForms Trigger

Avvia il flusso a ogni risposta completata.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/trigger-node.png" alt="Le impostazioni del trigger AltiusForms" width="480"></p>

- **Form**: scelto dall'elenco, tramite il suo indirizzo pubblico o il suo token.
- **Events**: *New Answer* (una risposta completata) e *Form Version Published* (è stata pubblicata una nuova versione del modulo: domande aggiunte, tolte o modificate — utile per tenere aggiornata una corrispondenza dei campi).
- **Options**:
  - *File Contents*: *Binary Data* (predefinito: file pronti da allegare a un'e-mail o da caricare, `file_0`, `file_1`…), *Base64 in JSON* oppure *Address Only*;
  - *Max Size of Inline Files (MB)*: oltre questa dimensione (tutti i file di una risposta insieme, 10 MB per default) un file arriva solo con il suo indirizzo; lo si legge con *Answer → Get File*. Per andare oltre (al massimo 50), aumenti anche `N8N_PAYLOAD_SIZE_MAX` in n8n: per default n8n rifiuta chiamate oltre i 16 MB, e il base64 ingrandisce i file di un terzo;
  - *Split Into Items By*: una sezione ripetibile (p. es. le righe di una nota spese). Il flusso riceve **un elemento per riga**: `row`, `row_index`, `row_count`, il resto della risposta in `data`, i file della riga in `files`, gli altri file (solo indirizzo) in `answer_files`. Una risposta senza righe dà comunque un elemento (`row: null`).

All'attivazione del flusso, il nodo registra il proprio indirizzo sul modulo (`PUT …/webhook/`, formato v2, segreto casuale); alla disattivazione lo ritira (`DELETE …/webhook/`). La registrazione è visibile in AltiusForms, in *Studio → Automazioni*, con il registro delle chiamate e il pulsante «Invia di nuovo».

Ogni chiamata viene verificata: firma `X-AltiusForms-Signature: t=<ora unix>,v1=HMAC_SHA256(secret, "<t>." + corpo)` e un'ora di meno di 5 minuti fa; altrimenti il nodo risponde 401 e il flusso non parte. AltiusForms ripete una chiamata rimasta senza risposta o respinta da un errore temporaneo (408, 425, 429, 5xx) dopo 1 min, 5 min, 30 min, 2 h, 6 h e 24 h; una ripetizione mantiene lo stesso `delivery_id`, utile per ignorare un doppione.

Uscita (*New Answer*):

```json
{
  "event": "submission.created",
  "delivery_id": "6d0f2b8e-…",
  "form": { "token": "3f1c9a52-…", "slug": "nota-spese", "name": "Nota spese", "title": "Nota spese", "version": 4 },
  "submission": { "id": 1234, "date_submitted": "2026-11-11T09:30:12+00:00", "form_version": 4 },
  "data": { "collaboratore": "Muster", "spese": [{ "data": "2026-11-03", "importo": 42.5, "giustificativo": "812" }] },
  "files": [{ "id": "812", "field": "giustificativo", "name": "scontrino.jpg", "content_type": "image/jpeg", "url": "https://…/files/812/", "binary_property": "file_0" }]
}
```

## AltiusForms (azioni)

| Risorsa | Operazione | Indirizzo dell'API |
| --- | --- | --- |
| Form | Get Many | `GET /api/v1/integration/forms/` |
| Form | Get (con le sue domande: nome, etichetta, tipo, percorso in `data`) | `GET …/forms/<token>/` |
| Form | Get Version | `GET …/forms/<token>/versions/<n>/` |
| Answer | Get Many (da una data, tutte le pagine lette) | `GET …/forms/<token>/submissions/?payload=v2` |
| Answer | Get | `GET …/submissions/<id>/` |
| Answer | Get PDF (dati binari) | `GET …/submissions/<id>/pdf/` |
| Answer | Get File (dati binari) | `GET …/submissions/<id>/files/<id del file>/` |
| Prefilled Link | Create | `POST …/forms/<token>/prefill/` |

*Get* e *Get Many* hanno le stesse opzioni *File Contents* e *Split Into Items By* del trigger. Gli elenchi dei moduli, delle sezioni ripetibili e delle domande vengono caricati dall'istanza.

**Prefilled Link → Create** restituisce un link personale al modulo, con alcune risposte già compilate e, se occorre, bloccate. Serve una versione di AltiusForms che abbia l'indirizzo `…/prefill/`; su un'istanza più vecchia il nodo risponde che l'istanza va aggiornata. Corpo inviato: `{"data": {…}, "email", "expires_at", "single_use", "locked"}`.

*Answer → Get Many*, suddiviso per la sezione `expenses`: un elemento per spesa, il resto della risposta in `data`.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/answers-output.png" alt="Risposte lette dal nodo AltiusForms, un elemento per spesa" width="520"></p>

## Esempi di flussi

**AltiusForms → e-mail con il PDF**

![Nuova risposta, il suo PDF, inviato per e-mail](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/workflow-pdf-email.png)

1. *AltiusForms Trigger*: *New Answer*.
2. *AltiusForms*: *Answer → Get PDF*, Form = lo stesso modulo, Answer ID = `{{ $json.submission.id }}`.
3. *Send Email* (oppure Gmail, Outlook): allegato `data`.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/action-node.png" alt="Answer → Get PDF" width="480"></p>

**AltiusForms → Google Sheets (una riga per spesa)**
1. *AltiusForms Trigger*: modulo «Nota spese», *Split Into Items By*: `spese`, *File Contents*: *Address Only*.
2. *Google Sheets → Append Row*: colonne `Data` = `{{ $json.row.data }}`, `Importo` = `{{ $json.row.importo }}`, `Collaboratore` = `{{ $json.data.collaboratore }}`, `Risposta` = `{{ $json.submission.id }}`.

**AltiusForms → bexio (un contatto per richiesta)**
1. *AltiusForms Trigger*: modulo «Richiesta d'offerta», evento *New Answer*, *File Contents*: *Address Only*.
2. *HTTP Request*: `POST https://api.bexio.com/2.0/contact`, credenziali *Header Auth* `Authorization: Bearer <token bexio>`, corpo JSON:
   `{"contact_type_id": 2, "name_1": "{{ $json.data.cognome }}", "name_2": "{{ $json.data.nome }}", "mail": "{{ $json.data.email }}", "user_id": 1, "owner_id": 1}`
   (i campi obbligatori sono quelli della documentazione dell'API di bexio).

**Recuperare risposte perse**: *Schedule Trigger* ogni notte → *AltiusForms: Answer → Get Many*, filtro *Submitted After* = `{{ $now.minus(1, 'day') }}`.

## Limiti

- Un'istanza accetta per default 120 chiamate al minuto sull'API d'integrazione; *Get Many* legge le risposte a pagine di 200.
- Il trigger è registrato solo mentre il flusso è attivo (o durante *Listen for test event*).

## Link

- [AltiusForms](https://altiusforms.com)
- [Documentazione dei nodi della community di n8n](https://docs.n8n.io/integrations/#community-nodes)

## Licenza

[MIT](LICENSE.md)
