# Changelog

## 0.1.3

- README with screenshots, and the same guide in French, German and Italian (README.fr.md, README.de.md, README.it.md), with a language bar.
- Messages name the plan by its name, Connecté.

## 0.1.2

- README and messages in English only, as n8n asks for verified community nodes; the plan keeps its name, Connecté.

## 0.1.1

- Published from GitHub Actions with npm provenance (required by n8n for verified community nodes). No change to the nodes.

## 0.1.0

- AltiusForms Trigger: New Answer and Form Version Published; registers its address on the form at activation (webhook v2, random secret) and removes it at deactivation; checks `X-AltiusForms-Signature` and refuses calls older than 5 minutes; files as binary data, base64 or address; one item per row of a repeatable section.
- AltiusForms: Form (Get Many, Get, Get Version), Answer (Get Many with paging, Get, Get PDF, Get File), Prefilled Link (Create, needs an instance with `…/prefill/`).
- Credential AltiusForms API: instance address and integration key.
