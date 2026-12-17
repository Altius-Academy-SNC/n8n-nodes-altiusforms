# Changelog

## 0.1.0

- AltiusForms Trigger: New Answer and Form Version Published; registers its address on the form at activation (webhook v2, random secret) and removes it at deactivation; checks `X-AltiusForms-Signature` and refuses calls older than 5 minutes; files as binary data, base64 or address; one item per row of a repeatable section.
- AltiusForms: Form (Get Many, Get, Get Version), Answer (Get Many with paging, Get, Get PDF, Get File), Prefilled Link (Create, needs an instance with `…/prefill/`).
- Credential AltiusForms API: instance address and integration key.
