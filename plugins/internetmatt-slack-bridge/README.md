# Slack Bridge

A portable, zero-secret **Pi Roam** plugin modeling Slack Code channel bindings and **OpenShell** sandbox egress approval requests with deterministic Slack Block Kit payloads and fail-closed consent enforcement (approvals require an explicit click confirmation; spoken and typed turns cannot approve egress).

No bot tokens, signing secrets, or network credentials are stored in this plugin. Wire outbound delivery through your own runtime credential broker.

## Install locally

```sh
pi-roam plugin install ./plugins/internetmatt-slack-bridge
```

## Verify

```sh
npm run check
npm test
```
