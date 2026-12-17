---
name: tanstack-upgrade
description: Bring every TanStack package to its latest release, majors included, and the code with it in one pull request. Use when a TanStack release lands, when asked to upgrade TanStack, or for the recurring upgrade run.
---

# TanStack upgrade

Workcell runs on TanStack end to end: AI and its harness, Router, Start, Query, DB, Store, Pacer, Table, Charts, and every TanStack package the catalog draws from. A run is a release of Workcell onto the TanStack of today. Every package moves to its latest release, every changelog entry gets read, and every hand-made part stands trial. Every new feature gets weighed, the patches shrink, and the open issues get checked against the new APIs. One run makes one issue and one pull request.

Work as a **maintainer** of TanStack. Each release is a list of code to delete and features to take.

- A **hand-made part** is code of ours that does what a TanStack API does, or does with an option.
- A **patch** is a loan. It stays while TanStack lacks the seam, it waits on an upstream thread, and each run tries to repay it.
- The **window** of a package runs from its pin in the catalog to its latest release on npm.

This file holds the method, and stays the same from run to run. A run writes its findings into its own pull request, and the next run starts from there.

## 1. Situation

- **The packages.** List each `@tanstack/*` entry of the catalog, with its pin and its latest release, majors included. A parent workspace that runs Workcell repeats the catalog: list its entries too. The MCP SDK packages that `@tanstack/ai-mcp` builds on are part of the stack, so list them as well. Run `npm view` from a folder outside the repositories: inside them, npm refuses with `EBADDEVENGINES` when the shell's Node.js is older than `devEngines`.
- **The new packages.** List every package each TanStack repository publishes that the catalog lacks: read the repository's `packages` folder and npm's `time.created`. GitHub releases lag behind npm, so npm and the changelogs on `main` hold the truth.
- **The last run.** Find the most recently merged pull request whose body holds a folded block summarised `<summary>TanStack audit</summary>`. Each **keep**, each patch and each upstream draft it names faces this window again.
- **Our upstream threads.** List every issue, discussion and pull request the user opened across the TanStack organization (search `org:TanStack author:@me`), in every repository, with its state. For a thread that closed, read the pull request that closed it against each ask of the thread: a closed thread can be a partial fix.
- **The patches.** List each patch file with the upstream thread it waits on.

Done when each package has its window, each new package is named, each upstream thread has its state, and each patch has its thread.

## 2. Bump

Move every pin to its latest release, majors included, in both catalogs at once. Install from the parent workspace, and refresh Workcell's own lockfile without an install of its own. Every other dependency stays where it is.

- **Lockfiles.** Run `pnpm dedupe --check` at the parent workspace and in Workcell. When a package takes a wide range, pnpm can keep an old copy beside the new one.
- **Peers.** Run `pnpm peers check` on the new tree and on the base. Each new line is a finding of step 4.
- **Patches.** Unpack each patched package at its new version, then dry-run its patch with `patch -p1 --forward --dry-run`. Each hunk that TanStack shipped goes. Each remaining hunk gets ported and regenerated for the new version.
- **Docs.** Refresh the local mirror with the docs script of the repository.
- **Majors and 0.x minors.** These break APIs. Follow their migration guide, and let the typecheck show each call site.

Done when each lockfile holds one version of each catalog package, the typecheck passes, and every patch applies to its new version.

## 3. Read the window

For each package that moved, read every entry from the pin to the latest release:

1. **The changelog** of its repository, and each pull request that an entry links. The body of the pull request gives the why, the limits, and what it left out.
2. **The source diff**: `npm diff --diff=<package>@<pin> --diff=<package>@<latest>`. Read each new export, each new option of an API we call, and its JSDoc.
3. **The skills** the package ships. A changed `SKILL.md` is the maintainers teaching agents a new way: read it in full.
4. **The docs.** Read each page added or updated in the window, each page the changelog links, and the migration guide of a major.

Read each new package of step 1 the same way, from its README and its docs.

Write the **digest**: one line per changelog entry and per new export, with its API name and the module of ours it can touch.

Done when every changelog entry, every new export, every updated page and every new package has its line.

## 4. Audit

The digest opens the audit, and the whole project is its scope. Every folder of `packages/*/src` faces the TanStack of today, whatever an earlier run settled. An old API we never adopted counts as much as a new one. Split the folders across subagents, and give each one the digest, the docs mirror, the installed sources and `AGENTS.md`.

Give each module one verdict:

- **delete**: a TanStack API covers the hand-made part.
- **adopt**: a TanStack feature serves a rule of `AGENTS.md`, also a feature we never tried.
- **re-route**: the docs build the same thing another way. Name the page and the gap.
- **keep**: TanStack cannot cover it. Name why, as read in the installed source.
- **upstream**: only a TanStack change fills the gap.

Each option set away from a TanStack default holds one of the five reasons of `AGENTS.md`, or goes back to the default. Each new package gets a verdict: adopt, or the rule it fails to serve. A bug the audit meets gets fixed, even one that predates the window.

Done when every folder, every non-default option and every new package carries a verdict, and each **keep** names its reason.

## 5. Fix

Land every **delete**, **adopt**, **re-route** and bug fix in the working tree. Each change gets a test that fails without it, with the host restart path that `AGENTS.md` asks for. Work too large for one pull request becomes an issue draft that names why it does not fit.

Done when the full check of the repository and the tests of each consumer of the parent workspace pass.

## 6. Issues and upstream

- **Open issues.** Read each open issue of the repository. An issue whose plan the window changes, simplifies or makes obsolete gets its update drafted, written for a reader who starts on the latest API.
- **Upstream threads.** Each **upstream** verdict and each patch hunk with no open thread gets an upstream thread drafted. Search the repository and its `main` for a duplicate first. Follow the repository's contribution rules: TanStack takes feature requests as discussions.

Done when every open issue is read, and each patch hunk has an open upstream thread or a draft.

## 7. Hand-off

Show these, in order:

1. the pins that moved
2. the digest
3. the verdicts
4. the drafts: the issue of the run, the issue updates, the new issues and the upstream threads

Every write on GitHub goes out under the user's account, so it waits for the user's go. On the go, create the issue of the run and move the work onto the branch it links. Open the pull request with the `create-pull-request` skill, then post the rest. The body of the pull request ends with a folded block, `<details><summary>TanStack audit</summary>`, which the next run reads in step 1:

- the pins that moved, and the new packages
- the digest
- one line per verdict
- each remaining patch, with its upstream thread
- the upstream threads and their state

Done when every check passes on the last push, and the audit section names every verdict.
