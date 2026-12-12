# Banco de dados — DeCaires 3D

Todos os arquivos SQL do sistema, na ordem em que foram criados.

## Seu banco no Neon JÁ ESTÁ PRONTO
Você já rodou estes arquivos ao longo do projeto. **Não precisa rodar nada de novo.**
Esta pasta serve de histórico e de backup da estrutura do banco.

## Se um dia precisar montar o banco do zero (ex.: novo projeto no Neon)
Rode no SQL Editor, nesta ordem, um de cada vez:

1. `schema.sql` — estrutura inicial (tabelas principais)
2. `migration_002.sql` até `migration_028.sql`, em ordem numérica
   (não existem 001 nem 013 — a numeração pulou)

Todas as migrações podem ser rodadas mais de uma vez sem estragar nada.
A `migration_028.sql` é só uma consulta de conferência: ela lista, não altera.

## Pasta `_nao_rodar/`
Guardados só por histórico. **Não rode no banco de produção.**
- `seed_dados_ficticios.sql` — os clientes e materiais de exemplo do começo do projeto.
- `reset_APAGA_TUDO.sql` — apaga TODOS os dados (clientes, pedidos, financeiro...).
