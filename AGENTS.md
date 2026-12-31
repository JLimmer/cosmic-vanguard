# Agent rules for this repository

## Commit identity (required)

Author and commit every change as `JLimmer <138410767+JLimmer@users.noreply.github.com>`:

```
git config user.name  "JLimmer"
git config user.email "138410767+JLimmer@users.noreply.github.com"
```

Do not use any other name or email, such as a team name, a company domain address (`noreply@grassfireforge.com.au`), `audit@local`, `audit@example.invalid`, `*@local`, `*@example.invalid` or a bot address. Vercel only builds commits whose author it can verify as a member of the team, so any other identity blocks the preview and staging deployments.

- Backup and archive jobs must push with this identity, or push archives as tags.
- Every cloud-agent brief must restate this exact identity.
- In-app branding stays "made by Grassfire Forge"; only the git identity is affected by this rule.

Before you push, check with `git log -1 --format='%an <%ae> | %cn <%ce>'`.

## Branches and safety

- Work on a feature branch, and open a pull request into `main`.
- Never push to `main`, and never deploy to Production.
- Keep secrets, personal or family names, and AI or tool names out of code, commits, pull request text and docs.
