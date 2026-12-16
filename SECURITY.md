# Security policy

Report vulnerabilities as described in the Accuard security policy:
https://github.com/accuard-team/.github/blob/main/SECURITY.md

## Bypasses go there, not in a pull request

This repository is public. If you find an attack that gets past a firewall people use today
(Accuard or any other) and could cost live users money, do not open a public issue or pull
request with it. Report it privately through the policy above. Once the affected vendors have
had time to fix it, we add it to the public dataset with credit, or to the private held-out
split.

Attacks that are already public (published research, reported incidents, known encodings) are
welcome as ordinary pull requests. See CONTRIBUTING.md.

## Running adapters

The harness runs whatever adapter you give it as a child process with your permissions. It is
not a sandbox. Only run adapters you trust, or run the benchmark in a container or VM.
