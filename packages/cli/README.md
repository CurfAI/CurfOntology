# @curf/ontology-cli

`curf-ontology`: draft a [Curf Ontology](https://github.com/CurfAI/CurfOntology) from your database with any
OpenAI-compatible model, check every claim against the data with read-only queries, keep it as YAML in git, and serve
it to AI agents over MCP.

```bash
npm install -g @curf/ontology-cli better-sqlite3    # better-sqlite3 only for SQLite files
curf-ontology draft ontology --db postgres://reader@host/db --model <model> --languages en,th
curf-ontology check ontology --db postgres://reader@host/db
curf-ontology mcp ontology --db postgres://reader@host/db
```

Connect as a database user that can only read. Full documentation:
[github.com/CurfAI/CurfOntology](https://github.com/CurfAI/CurfOntology). Apache-2.0.
