# Instruções para agentes

Este é o repositório **público** do perfil do GitHub: o `README.md` da raiz aparece em `github.com/fernandoparreiras`. Trate toda mudança como publicação.

## O que é gerado

O workflow `profile-dashboard.yml` roda todo dia e faz commit direto na `main`. Não edite à mão:

- os blocos do `README.md` entre `profile-metrics:start/end` e `profile-work:start/end`;
- `assets/profile-dashboard-work.svg` e `assets/profile-metrics.json`.

Para mudar esses blocos, altere `scripts/generate-profile-dashboard.mjs`. Por causa dos commits diários, faça `git fetch` antes de começar e antes de abrir o PR.

## Regras

- Não inclua nomes de repositórios privados, clientes, valores ou dados pessoais. O critério das métricas está em `docs/profile-metrics-methodology.md`.
- Não invente números, cargos ou resultados.
- Mudanças entram por branch e PR.

## Validação

```bash
node --check scripts/generate-profile-dashboard.mjs
node --check scripts/collect-profile-work-activity.mjs
node --test scripts/generate-profile-dashboard.test.mjs
```
