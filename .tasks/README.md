# Tasks

This directory is a git-versioned task tree in the `.tasks` convention v2,
managed by the `tasks` CLI. Every file is plain markdown and safe to read;
make changes through the CLI, which enforces the rules below.

## Layout

```txt
.tasks/
  config.yml        version: 2, plus optional scope, session timeout, archive threshold, actors, docs, projects
  README.md         this file
  .gitignore        keeps .locks/ out of version control
  index.md          optional generated overview; refresh with `tasks reindex`
  <group>/          a directory without task.md: organizational only
    <task>/         a directory with task.md is a task; its id is its path
      task.md       the definition: frontmatter and body
      state.md      where the work stands: the resume point
      design.md     decisions and why
      plan.md       steps, files, verification
      log.md        what happened; appended by the CLI
      <child>/      a child task: a part of the parent's deliverable
  .archive/         archived tasks, excluded from every query
  .locks/           transient lock and session files
```

## For an agent starting work

```sh
tasks mine                                # your claims and your inbox
tasks resume <task>                       # everything needed to continue one
tasks ready --json                        # what is free to take, best first
tasks claim --next --session <token>      # take the first ready task
tasks state <task> < state.md             # save the resume point
tasks pause <task> -m "where it stands"   # stop; the resume point stays
tasks done <task> -m "what was delivered" # finish
```

Use one session token for every command of a session (`--session`, or
`TASKS_SESSION`), and name yourself with `TASKS_ACTOR`.

## Rules the CLI enforces

- **A fixed lifecycle.** `BACKLOG`, `TODO`, `IN_PROGRESS`, `PAUSED`, `DONE`,
  `CANCELLED`, changed only by transition commands; overviews show a computed
  situation instead (`ready`, `blocked by X`, `waiting for X`, …).
- **Gates.** A task is claimed only when every `depends_on` task is `DONE`, and
  done only when its children and `finishes_after` tasks are resolved; anything
  missing, archived or unreadable blocks.
- **Containment.** `defer`, `schedule` and `cancel` reach the whole subtree,
  and a claimed or assigned task holds everything beneath it.
- **A resume point.** `pause` and `handoff` need a `state.md`; `release` is
  for a claim that produced none.
- **Claims.** A claim is protected while its session is live; an orphaned one
  can be taken over. `--force` overrides authorization, holds and the start
  gate, never the finish gate; the log records every forced transition (a
  forced `state` write is not logged).

Exit codes: 0 success, 1 internal, 2 usage, 3 not found, 4 conflict. Every
command accepts `--json`; errors then arrive as JSON on stderr. Branch on the
exit code, never on message text.

## Frontmatter

The YAML block at the top of `task.md` is machine-owned: the CLI rewrites it in
canonical form and does not keep comments there. The markdown body below it is
yours. `tasks validate` reports anything inconsistent.
