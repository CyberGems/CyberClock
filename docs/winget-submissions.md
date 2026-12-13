# Winget submissions

**English** · [Español](winget-submissions.es.md)

Maintainer instructions for CyberClock submissions. Automatic releases keep queued PRs frozen by default.

## Replacing a defective queued version

Automatic release submissions still freeze a PR with `Validation-Completed`. If its installer has a confirmed defect, publish a corrected stable release with a higher version and its own installer assets first. Never replace a binary at the old URL or reuse the old version number. The explicit exception below restarts validation and review; it does not guarantee the same review priority.

Run the submission workflow manually, supplying all three replacement fields:

```powershell
gh workflow run submit-winget.yml --repo CyberGems/CyberClock -f release_tag="v{version}" -f replace_queued_pr="{number}" -f replace_queued_version="{defective-version}" -f replacement_reason="{reason}"
```

- `inputs.release_tag` identifies the latest published stable release, which must be newer than the queued version.
- `inputs.replace_queued_pr` identifies the exact existing PR. The script refuses missing, mismatched or multiple pending package PRs instead of creating another one or closing duplicates.
- `inputs.replace_queued_version` must match the defective version currently in that PR.
- `inputs.replacement_reason` is a nonempty, single-line explanation of at most 1000 characters. It is recorded in the managed PR description while preserving reviewer notes.

The script pauses review by converting the PR to a draft, advances its existing branch with a non-forced commit, verifies the version, file set and manifest blob hashes, then restores review readiness. A PR that was already a draft stays a draft.

If replacement or verification fails after pausing, inspect the PR and leave it in draft until the corrected manifests are confirmed; retrying an already recorded replacement makes no further writes or automatic draft changes.

For local use, pass `--replace-queued-pr`, `--replace-queued-version` and `--replacement-reason` alongside `--manifest-directory`. Hosted release, push and pull-request events cannot request the exception.

The token needs access to the owned fork and upstream PRs, including `workflow` when the branch incorporates upstream workflow changes. The default flow also checks the freeze again before updating a branch, so validation completing during a run cannot silently unfreeze it.
