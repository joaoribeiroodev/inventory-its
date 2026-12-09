# Revisão técnica — inventory-its

**Data:** 04/12/2026  
**Repositório revisado:** `joaoribeiroodev/inventory-its`  
**Commit analisado:** `1964cfa120215584a32e16d866b4ee3e6132b754` (`2026-12-03`)  
**Escopo:** backend Express/Prisma, painel Next.js, app Expo/SQLite, dependências e deploy Docker. Revisão estática do código e `npm audit --omit=dev`; não foi feito pentest contra produção nem validação funcional dos clientes.

## Resumo executivo

O projeto já tem uma base útil: separa API, painel e app móvel; aplica escopo por departamento em várias consultas; usa hash bcrypt; inclui modo offline e histórico; e mantém o banco sem porta publicada pelo Compose. Ainda assim, **não recomendaria expor a instalação a usuários reais antes de corrigir os itens críticos abaixo**.

O achado de maior impacto é uma falha de autorização nas exclusões: um usuário de gerência, cujo acesso deveria se limitar aos próprios departamentos, consegue excluir itens de qualquer departamento se souber ou enumerar seus IDs. O cliente móvel também parece estar em protocolo antigo e incompatível com a API atual, afetando sincronização e operações básicas. Há ainda dependências vulneráveis, tráfego HTTP sem criptografia no deploy documentado e controles incompletos para sessões, uploads e sincronização.

## Achados priorizados

### P1 — Gerência pode excluir itens fora de seu escopo

As rotas de exclusão permitem `admin` e `gerencia`, mas os controladores `excluir` e `excluirVarios` não verificam `podeOperarDepartamento` nem aplicam `filtroDepartamento`. Como gerência não tem visão global segundo o modelo de autorização do próprio projeto, pode excluir item de outro departamento por ID. A exclusão em cascata apaga fotos e histórico de movimentação; a rota em lote amplia o impacto.

**Evidência:** [itens.routes.js](../work/inventory-its/backend/src/routes/itens.routes.js) e [itens.controller.js](../work/inventory-its/backend/src/controllers/itens.controller.js). Corrigir a autorização no servidor para cada item antes de qualquer exclusão; aplicar transação e auditoria detalhada também no lote.

### P1 — App móvel usa rotas e payloads removidos da API

O app ainda chama `/setores` e `/lotes`, mantém campos como `codigo`, `numeroEtiqueta`, `setorNovoId` e usa tabelas/cache de setores. A API atual só monta rotas de departamentos e removeu etiquetas/lotes; a sincronização atual espera `departamentoNovoId`. O `app.json` ainda aponta por padrão para um endpoint hospedado antigo, enquanto o guia de deploy instrui o uso do servidor interno. Isso indica quebra de reconexão, carga do cache, cadastro/conferência e sincronização offline após a reformulação.

**Evidência:** [api.js do app](../work/inventory-its/app/src/services/api.js), [syncService.js](../work/inventory-its/app/src/services/syncService.js), [queries.js](../work/inventory-its/app/src/database/queries.js), [rotas da API](../work/inventory-its/backend/src/routes/index.js), [eventos.controller.js](../work/inventory-its/backend/src/controllers/eventos.controller.js) e [app.json](../work/inventory-its/app/app.json). Definir um contrato de API versionado e atualizar app, migração do SQLite e backend em conjunto; incluir compatibilidade/migração para eventos offline já enfileirados.

### P1 — Dependências com avisos de segurança conhecidos

`npm audit --omit=dev` reportou:

- **backend:** 4 vulnerabilidades transitivas (1 alta, 3 moderadas), incluindo `body-parser` vulnerável a DoS e avisos envolvendo `qs` e `uuid`;
- **web:** 2 vulnerabilidades (1 crítica e 1 alta), ligadas a `next` e dependências associadas;
- **app:** 46 vulnerabilidades transitivas (2 críticas, 21 altas, 15 moderadas e 8 baixas) na árvore Expo/React Native.

Esses números vêm do lockfile na data da revisão; não significam que cada caminho vulnerável é alcançável no runtime. Ainda assim, a versão do Next está na linha 14 e o Expo na linha 51, com ampla superfície transitiva antiga. Atualizar com plano por plataforma, revisar breaking changes e repetir a auditoria/build antes do release. Não aplicar `npm audit fix --force` às cegas.

**Evidência:** [package-lock do backend](../work/inventory-its/backend/package-lock.json), [package-lock web](../work/inventory-its/web/package-lock.json), [package-lock app](../work/inventory-its/app/package-lock.json). Auditoria executada pelo npm; detalhes dos advisories estão no relatório gerado pelo registry.

### P1 — API e credenciais trafegam em HTTP no deploy recomendado

O exemplo de deploy publica as portas da API e painel diretamente no host e documenta `http://IP_DO_SERVIDOR`. Login, JWT de 30 dias e dados de inventário podem ser observados ou alterados por alguém com acesso à rede local (por exemplo, Wi‑Fi compartilhado ou dispositivo comprometido). A suposição de que “só a rede interna” é uma barreira insuficiente.

**Evidência:** [.env.example](../work/inventory-its/.env.example) e [docker-compose.yml](../work/inventory-its/docker-compose.yml). Colocar proxy reverso com TLS, redirecionar HTTP para HTTPS, restringir portas ao proxy/firewall e documentar renovação de certificados. Em paralelo, eliminar segredos de desenvolvimento como valores funcionais de seed; o seed atual imprime a senha em claro no console quando cria o admin.

### P1 — Token longo, sem revogação e sem revalidar conta ativa

O JWT dura 30 dias por padrão e carrega papel/departamentos como claims. O middleware confia nas claims sem buscar o estado atual da conta. Assim, desativar um usuário ou remover seu departamento não invalida o token emitido; a pessoa mantém acesso até expiração. A decisão de continuar o app offline explica o armazenamento local, mas não deveria estender a validade do token recebido pela API.

**Evidência:** [jwt.js](../work/inventory-its/backend/src/utils/jwt.js), [auth.js](../work/inventory-its/backend/src/middlewares/auth.js) e [app.js do painel](../work/inventory-its/web/src/contexts/AuthContext.js). Adotar access tokens curtos, refresh/revogação por sessão ou `tokenVersion`, checar conta ativa e alterações de autorização no servidor. Para a operação offline, separar identidade local de autorização sincronizada e expor claramente o limite de ações offline.

### P1 — Upload de foto permite abuso de espaço e publicação sem autorização

`multer` grava o arquivo em disco antes do controlador confirmar se o usuário pode acessar o item. O filtro confia no `mimetype` fornecido pelo cliente; não valida assinatura/conteúdo da imagem. O limite é 12 MB por arquivo, mas não há cota por usuário/item, limite global de volume nem limpeza de órfãos. Além disso, `/uploads` é servido estaticamente sem autenticação. Uma conta autenticada de outro departamento pode consumir espaço com uploads negados e qualquer pessoa que obtenha a URL pode abrir a foto.

**Evidência:** [fotos.routes.js](../work/inventory-its/backend/src/routes/fotos.routes.js), [uploadFotos.js](../work/inventory-its/backend/src/utils/uploadFotos.js), [fotos.controller.js](../work/inventory-its/backend/src/controllers/fotos.controller.js) e [app.js](../work/inventory-its/backend/src/app.js). Autorizar o item antes de persistir o arquivo, verificar conteúdo real, impor quotas/rate limit e servir por endpoint autenticado ou URLs assinadas; limpar arquivo se falhar a gravação do registro.

### P1 — Eventos de sincronização não têm limite de lote e permitem corrida

`POST /eventos/sync` aceita qualquer quantidade de eventos e processa sequencialmente com várias consultas por evento; o middleware JSON usa limite padrão não explicitado. Lotes grandes podem consumir CPU, conexões e memória. A verificação “UUID já existe” e a inserção não são atômicas; chamadas concorrentes podem competir. O dispositivo é obtido por `upsert` de identificador global sem conferir se pertence ao usuário autenticado, possibilitando associar atividade a um dispositivo registrado por outra conta.

**Evidência:** [eventos.controller.js](../work/inventory-its/backend/src/controllers/eventos.controller.js) e [app.js](../work/inventory-its/backend/src/app.js). Definir limite estrito de lote e tamanho/campos, validar UUID/data/enums, vincular dispositivo ao usuário, impor idempotência com tratamento explícito da restrição única e processar transacionalmente por lote/item. Reavaliar replay por timestamp do aparelho: relógios incorretos ou eventos conflitantes podem reescrever o estado corrente.

### P2 — Endpoint público de logs permite falsificar eventos e crescer a tabela

`POST /logs` é intencionalmente anônimo e o cliente escolhe `nivel`, `acao`, `mensagem`, `detalhes` e `origem`. O limite atual é por IP, 60/minuto; não há retenção, limite diário, política de amostragem nem proteção contra falsificação de eventos de sucesso. A rota permite inundar banco e alertas/logs administrativos.

**Evidência:** [logs.routes.js](../work/inventory-its/backend/src/routes/logs.routes.js), [rateLimit.js](../work/inventory-its/backend/src/middlewares/rateLimit.js) e [logs.controller.js](../work/inventory-its/backend/src/controllers/logs.controller.js). Tornar anônimo apenas um formato mínimo de erro pré-login, atribuir origem/nivel no servidor, impor tamanho e rate limit distribuído, e configurar retenção/particionamento. Evitar guardar identificadores de login e stack traces ou dados pessoais sem necessidade.

### P2 — Listagens e sincronização carregam todos os itens

`GET /itens`, exportação e `/itens/sync` não paginam nem limitam a quantidade retornada. O custo cresce com o inventário, e o cliente móvel baixa o catálogo inteiro em cada sincronização. Logs e históricos também precisam de limites consistentes; o log já possui paginação, o que é um bom padrão a estender.

**Evidência:** [itens.controller.js](../work/inventory-its/backend/src/controllers/itens.controller.js), [eventos.controller.js](../work/inventory-its/backend/src/controllers/eventos.controller.js). Implementar paginação por cursor, sync incremental por `updatedAt`/versão e tombstones para exclusões; limitar exportação ou gerar em background.

### P2 — Operações críticas não são atômicas e o histórico pode divergir

Cadastro de item, criação do evento inicial e log são operações separadas; movimentação também grava evento e depois atualiza item sem transação. Uma falha intermediária deixa estado/histórico divergentes. Edições diretas de localização/categoria não têm trilha de auditoria equivalente, apesar da proposta de uso como inventário auditável.

**Evidência:** [itens.controller.js](../work/inventory-its/backend/src/controllers/itens.controller.js). Agrupar mudanças de item e evento na mesma transação, considerar padrão outbox para logs e sincronização, e definir quais alterações devem gerar histórico imutável.

### P2 — Autenticação web depende de `localStorage`

O JWT fica disponível ao JavaScript da página. Se surgir XSS em qualquer tela ou dependência, o token pode ser extraído e reutilizado. Não encontrei cabeçalhos de segurança configurados no Next nem estratégia de CSP no `next.config.js`.

**Evidência:** [AuthContext.js](../work/inventory-its/web/src/contexts/AuthContext.js), [api.js](../work/inventory-its/web/src/services/api.js), [next.config.js](../work/inventory-its/web/next.config.js). Preferir sessão em cookie `HttpOnly`, `Secure`, `SameSite` com proteção CSRF e CSP/cabeçalhos adequados; se mantiver token no navegador, reduzir TTL e reforçar prevenção de XSS.

## Oportunidades para evoluir o produto

1. **Governança do inventário:** ciclo de vida do bem (aquisição, responsável, centro de custo, condição, manutenção, descarte), anexos/notas e trilha de auditoria não destrutiva.
2. **Auditoria de departamento:** campanhas com período, responsável, progresso, itens esperados/encontrados/ausentes, divergências, confirmação por foto e fechamento/reabertura com justificativa. Validar que o modo prometido nas descrições está implementado ponta a ponta.
3. **Offline confiável:** sincronização incremental, fila com estados de conflito/rejeição e retentativa, resolução de conflitos visível, migração do banco local e suporte a logout/troca de usuário sem misturar filas entre contas.
4. **Relatórios:** filtros salvos, exportação limitada/agendada, histórico de alterações e indicadores por departamento, terminal, situação e idade do cadastro.
5. **Gestão de acesso:** permissões explícitas por ação além de papel, revisão periódica de acessos, MFA para administradores, recuperação de senha e sessão/dispositivo visível com revogação.
6. **Operação:** backups automáticos do Postgres e fotos fora do mesmo host, teste recorrente de restauração, monitoramento de disponibilidade/erros, retenção dos logs e alertas de disco/volume.
7. **Experiência e integração:** importação validada com prévia/relatório de erros, API versionada, documentação OpenAPI e integração SSO/IdP se disponível na organização.

## Plano de ação sugerido

**Imediato:** corrigir autorização de exclusão; decidir se o app móvel antigo ainda é suportado e, se sim, alinhar seu contrato com o backend; colocar TLS no caminho de produção; atualizar Next e corrigir advisories mais críticos; revisar seed e remover impressão de senha.

**Próxima etapa:** centralizar validação de payload, quotas para upload/log/sync, vínculo de dispositivo, sessões revogáveis, transações para mudanças de estado e paginação.

**Evolução:** API versionada, sync incremental e resolução de conflitos, trilha de auditoria, campanhas de inventário e rotinas operacionais de backup/restauração.

## Limites desta revisão

O clone foi feito do estado do branch padrão observado em 04/12/2026. O relatório não confirma a configuração real do servidor, regras de firewall, existência de dados sensíveis em produção nem quais builds móveis estão em circulação. A contagem do `npm audit` é dependente do advisory database do npm e deve ser reexecutada no pipeline de release. Não foram feitas alterações no código nem executados testes automatizados.
