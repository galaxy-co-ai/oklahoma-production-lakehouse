# Security policy

## Scope

This project processes only public data published by the Oklahoma
Corporation Commission. It contains no credentials, no tokens, and no
private data; the Databricks workspace it runs in is a personal Free
Edition workspace, and nothing in this repository grants access to it.

The realistic security concerns here are supply-chain issues in
dependencies, accidental secret commits, and defects that corrupt
published results. All three are in scope for a report.

## Reporting a vulnerability

Please report privately, not in the public issue tracker:

- GitHub: use "Report a vulnerability" under this repository's Security
  tab (private vulnerability reporting is enabled), or
- Email: dalton@galaxyco.ai

Include what you found, where (file, notebook, or workflow), and the
impact as you understand it. You will get an acknowledgement within a
few days; this is a one-person project, so fixes land as fast as one
person can verify them.

## Supported versions

Only the latest state of `main` and the most recent release are
supported. There are no maintained legacy branches.

## Secrets

Never commit a Databricks token, a cloud credential, or any other
secret. If one is committed by accident, rotate it first, then report
it through the channels above so the history can be cleaned.
