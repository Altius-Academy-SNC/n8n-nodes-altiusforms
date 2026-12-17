<p align="center">
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.md">English</a> ·
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.fr.md">Français</a> ·
  <b>Deutsch</b> ·
  <a href="https://github.com/Altius-Academy-SNC/n8n-nodes-altiusforms/blob/main/README.it.md">Italiano</a>
</p>

# n8n-nodes-altiusforms

[n8n](https://n8n.io)-Nodes für [AltiusForms](https://altiusforms.com): Jede Antwort auf ein Formular geht an Ihre andere Software (Buchhaltung, Tabellen, E-Mail, CRM…), ohne Entwickler.

![Eine Spesenabrechnung in Google Sheets, eine Zeile pro Ausgabe](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/workflow-google-sheets.png)

*Die Oberfläche von n8n ist englisch. Die Namen der Einstellungen stehen deshalb so, wie sie dort erscheinen.*

## Voraussetzungen

- **Das Angebot Connecté** auf Ihrer AltiusForms-Instanz. Ohne es funktioniert der Schlüssel, liest aber weder Antworten noch PDF noch Dateien, und der Trigger kann sich nicht anmelden.
- **Ein Integrationsschlüssel**, erstellt von einer Administratorin oder einem Administrator der Instanz unter *API und Integration → Integrationsschlüssel*:
  - Umfang **Integration verwalten** für den Trigger (er trägt seine Adresse beim Formular ein und entfernt sie wieder); **Nur lesen** genügt, um Formulare und Antworten zu lesen;
  - kreuzen Sie **Auch interne Formulare** an für Formulare, die angemeldeten Personen oder Gruppen vorbehalten sind;
  - der Schlüssel handelt für die Person, die ihn erstellt hat: Er sieht die Formulare, die diese Person verwaltet.
- Für den Trigger **ein aus dem Internet erreichbares n8n**: n8n Cloud oder ein selbst betriebenes n8n mit öffentlicher https-Adresse (`WEBHOOK_URL`). AltiusForms ruft nie eine lokale oder private Adresse auf.

![Die Integrationsschlüssel in AltiusForms](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/integration-keys-de.png)

## Installation

In n8n: *Settings → Community nodes → Install*, Paketname `n8n-nodes-altiusforms`, dann *Install*. Die Nodes **AltiusForms** und **AltiusForms Trigger** erscheinen im Node-Bereich. Siehe die [Installationsanleitung für Community-Nodes](https://docs.n8n.io/integrations/community-nodes/installation/) von n8n.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/nodes-panel.png" alt="Die Trigger und Aktionen von AltiusForms im Node-Bereich von n8n" width="380"></p>

## Zugangsdaten

Erstellen Sie Zugangsdaten **AltiusForms API**:

| Feld | Wert |
| --- | --- |
| Instance URL | die Adresse Ihrer Instanz, z. B. `https://name.altiusforms.com` |
| Integration Key | der Schlüssel `afi_…` (nur einmal angezeigt, bei der Erstellung) |

Der Test ruft `GET /api/v1/integration/` auf. Meldet er, dass das Angebot Connecté fehlt, ist der Schlüssel gültig, aber die Instanz hat das Angebot nicht.

## AltiusForms Trigger

Startet den Workflow bei jeder abgeschlossenen Antwort.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/trigger-node.png" alt="Die Einstellungen des AltiusForms Trigger" width="480"></p>

- **Form**: aus der Liste gewählt, über seine öffentliche Adresse oder sein Token.
- **Events**: *New Answer* (eine abgeschlossene Antwort) und *Form Version Published* (eine neue Version des Formulars wurde veröffentlicht: Fragen hinzugefügt, entfernt oder geändert — nützlich, um eine Zuordnung aktuell zu halten).
- **Options**:
  - *File Contents*: *Binary Data* (Standard: Dateien bereit zum Anhängen an eine E-Mail oder zum Hochladen, `file_0`, `file_1`…), *Base64 in JSON* oder *Address Only*;
  - *Max Size of Inline Files (MB)*: Darüber (alle Dateien einer Antwort zusammen, standardmässig 10 MB) kommt eine Datei nur mit ihrer Adresse; sie wird mit *Answer → Get File* gelesen. Für mehr (höchstens 50) erhöhen Sie auch `N8N_PAYLOAD_SIZE_MAX` in n8n: Standardmässig lehnt n8n Aufrufe über 16 MB ab, und Base64 macht Dateien um ein Drittel grösser;
  - *Split Into Items By*: ein wiederholbarer Abschnitt (z. B. die Zeilen einer Spesenabrechnung). Der Workflow erhält **ein Element pro Zeile**: `row`, `row_index`, `row_count`, den Rest der Antwort in `data`, die Dateien der Zeile in `files`, die übrigen Dateien (nur Adresse) in `answer_files`. Eine Antwort ohne Zeilen ergibt trotzdem ein Element (`row: null`).

Beim Aktivieren des Workflows trägt der Node seine Adresse beim Formular ein (`PUT …/webhook/`, Format v2, zufälliges Geheimnis); beim Deaktivieren entfernt er sie (`DELETE …/webhook/`). Die Anmeldung ist in AltiusForms sichtbar, unter *Studio → Automatisierungen*, mit dem Aufrufprotokoll und der Schaltfläche «Erneut senden».

Jeder Aufruf wird geprüft: Signatur `X-AltiusForms-Signature: t=<Unix-Zeit>,v1=HMAC_SHA256(secret, "<t>." + body)` und eine Zeit, die weniger als 5 Minuten zurückliegt; sonst antwortet der Node mit 401 und der Workflow startet nicht. AltiusForms wiederholt einen Aufruf ohne Antwort oder mit einem vorübergehenden Fehler (408, 425, 429, 5xx) nach 1 Min., 5 Min., 30 Min., 2 Std., 6 Std. und 24 Std.; eine Wiederholung behält dieselbe `delivery_id`, was hilft, Doppelte zu ignorieren.

Ausgabe (*New Answer*):

```json
{
  "event": "submission.created",
  "delivery_id": "6d0f2b8e-…",
  "form": { "token": "3f1c9a52-…", "slug": "spesenabrechnung", "name": "Spesenabrechnung", "title": "Spesenabrechnung", "version": 4 },
  "submission": { "id": 1234, "date_submitted": "2026-11-11T09:30:12+00:00", "form_version": 4 },
  "data": { "mitarbeiter": "Muster", "ausgaben": [{ "datum": "2026-11-03", "betrag": 42.5, "beleg": "812" }] },
  "files": [{ "id": "812", "field": "beleg", "name": "quittung.jpg", "content_type": "image/jpeg", "url": "https://…/files/812/", "binary_property": "file_0" }]
}
```

## AltiusForms (Aktionen)

| Ressource | Operation | API-Adresse |
| --- | --- | --- |
| Form | Get Many | `GET /api/v1/integration/forms/` |
| Form | Get (mit seinen Fragen: Name, Bezeichnung, Typ, Pfad in `data`) | `GET …/forms/<token>/` |
| Form | Get Version | `GET …/forms/<token>/versions/<n>/` |
| Answer | Get Many (ab einem Datum, alle Seiten gelesen) | `GET …/forms/<token>/submissions/?payload=v2` |
| Answer | Get | `GET …/submissions/<id>/` |
| Answer | Get PDF (Binärdaten) | `GET …/submissions/<id>/pdf/` |
| Answer | Get File (Binärdaten) | `GET …/submissions/<id>/files/<Datei-ID>/` |
| Prefilled Link | Create | `POST …/forms/<token>/prefill/` |

*Get* und *Get Many* haben dieselben Optionen *File Contents* und *Split Into Items By* wie der Trigger. Die Listen der Formulare, wiederholbaren Abschnitte und Fragen werden von der Instanz geladen.

**Prefilled Link → Create** liefert einen persönlichen Link zum Formular, mit bereits ausgefüllten und bei Bedarf gesperrten Antworten. Dafür braucht es eine AltiusForms-Version mit der Adresse `…/prefill/`; bei einer älteren Instanz meldet der Node, dass die Instanz aktualisiert werden muss. Gesendeter Inhalt: `{"data": {…}, "email", "expires_at", "single_use", "locked"}`.

*Answer → Get Many*, aufgeteilt nach dem Abschnitt `expenses`: ein Element pro Ausgabe, der Rest der Antwort in `data`.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/answers-output.png" alt="Vom AltiusForms-Node gelesene Antworten, ein Element pro Ausgabe" width="520"></p>

## Beispiel-Workflows

**AltiusForms → E-Mail mit dem PDF**

![Neue Antwort, ihr PDF, per E-Mail gesendet](https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/workflow-pdf-email.png)

1. *AltiusForms Trigger*: *New Answer*.
2. *AltiusForms*: *Answer → Get PDF*, Form = dasselbe Formular, Answer ID = `{{ $json.submission.id }}`.
3. *Send Email* (oder Gmail, Outlook): Anhang `data`.

<p align="center"><img src="https://raw.githubusercontent.com/Altius-Academy-SNC/n8n-nodes-altiusforms/main/docs/images/action-node.png" alt="Answer → Get PDF" width="480"></p>

**AltiusForms → Google Sheets (eine Zeile pro Ausgabe)**
1. *AltiusForms Trigger*: Formular «Spesenabrechnung», *Split Into Items By*: `ausgaben`, *File Contents*: *Address Only*.
2. *Google Sheets → Append Row*: Spalten `Datum` = `{{ $json.row.datum }}`, `Betrag` = `{{ $json.row.betrag }}`, `Mitarbeiter` = `{{ $json.data.mitarbeiter }}`, `Antwort` = `{{ $json.submission.id }}`.

**AltiusForms → bexio (ein Kontakt pro Anfrage)**
1. *AltiusForms Trigger*: Formular «Offertanfrage», Ereignis *New Answer*, *File Contents*: *Address Only*.
2. *HTTP Request*: `POST https://api.bexio.com/2.0/contact`, Zugangsdaten *Header Auth* `Authorization: Bearer <bexio-Token>`, JSON-Inhalt:
   `{"contact_type_id": 2, "name_1": "{{ $json.data.nachname }}", "name_2": "{{ $json.data.vorname }}", "mail": "{{ $json.data.email }}", "user_id": 1, "owner_id": 1}`
   (die Pflichtfelder sind die der API-Dokumentation von bexio).

**Verpasste Antworten nachholen**: *Schedule Trigger* jede Nacht → *AltiusForms: Answer → Get Many*, Filter *Submitted After* = `{{ $now.minus(1, 'day') }}`.

## Grenzen

- Eine Instanz nimmt standardmässig 120 Aufrufe pro Minute auf der Integrations-API an; *Get Many* liest die Antworten in Seiten zu 200.
- Der Trigger ist nur angemeldet, solange der Workflow aktiv ist (oder während *Listen for test event*).

## Links

- [AltiusForms](https://altiusforms.com)
- [Dokumentation der Community-Nodes von n8n](https://docs.n8n.io/integrations/#community-nodes)

## Lizenz

[MIT](LICENSE.md)
