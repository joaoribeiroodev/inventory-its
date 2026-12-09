# Definição do app mobile — inventory-its

**Versão:** 1.0  
**Data:** 04/12/2026  
**Base:** análise do commit `1964cfa` e do modelo atual de operação.

## 1. Decisão central

O app mobile será uma ferramenta **offline-first de operação de inventário baseada em evidência fotográfica**.

O operador deve conseguir, sem conexão:

- consultar o inventário autorizado que foi sincronizado;
- localizar um item por busca textual, filtros e catálogo visual;
- conferir descrição, departamento, terminal, localização e situação;
- registrar uma conferência com foto;
- registrar mudança de situação, localização ou departamento;
- cadastrar item quando sua função permitir;
- continuar trabalhando quando a rede cair, vendo claramente o que está pendente.

Com conexão, o app sincroniza eventos, fotos, alterações permitidas e o catálogo. O painel web continua sendo o local de administração, relatórios, usuários, departamentos e auditoria ampla.

## 2. O que o app deve resolver no campo

O fluxo principal deve levar poucos toques:

1. Abrir o app e ver status de rede, última sincronização e pendências.
2. Tocar em **Conferir item**.
3. Encontrar o item por busca, filtros ou lista visual.
4. Comparar a foto de cadastro com o equipamento presente no local.
5. Fotografar o item atual; a conferência só é concluída depois da confirmação explícita do operador.
6. Escolher uma ação: **Conferir**, **Alterar situação**, **Mover**, **Editar cadastro** ou **Adicionar evidência**.
7. Salvar. A tela deve informar se foi enviado ao servidor ou colocado na fila offline.
8. Exibir a fila com estados claros: pendente, sincronizando, sincronizado, conflito ou erro que exige ação.

Etiquetas, códigos de barras, QR codes, números de patrimônio e qualquer scanner estão fora do produto. A identidade técnica continua sendo o `itemId`, mas a identidade operacional é confirmada pela comparação entre a foto de cadastro e a foto atual do item. A foto não é um enfeite do cadastro: ela é a evidência que sustenta a confiança da conferência.

## 3. Perfis e capacidades

O servidor continua sendo a autoridade. O app recebe as permissões atuais na sessão e bloqueia a interface por conveniência, mas cada ação é validada novamente pela API.

| Perfil | Pode fazer no app |
|---|---|
| `admin` | Consultar e operar todos os departamentos; administrar ações de inventário. Gestão de usuários e configurações globais fica no web. |
| `gerencia` | Operar somente departamentos atribuídos; consultar inventário e histórico autorizado. |
| `supervisor` | Cadastrar, editar, mover, conferir e corrigir itens dos departamentos atribuídos. |
| `encarregado` | Conferir, movimentar e adicionar evidências nos departamentos atribuídos; sem apagar cadastro. |
| `operador` | Conferir, alterar situação/localização e registrar movimentação nos departamentos atribuídos. |

Excluir item não será uma ação normal do mobile. A exclusão, se mantida, deve ocorrer no web com confirmação, motivo obrigatório e retenção/auditoria; o mobile pode solicitar arquivamento ou sinalizar duplicidade.

## 4. Navegação proposta

### 4.1 Início

Tela inicial com:

- botão grande **Conferir item**;
- botão **Novo item**, somente quando autorizado;
- resumo de pendências e conflitos;
- status online/offline;
- data/hora da última sincronização;
- atalho para **Campanha de inventário** quando esse módulo existir.

### 4.2 Encontrar item

Uma única tela com dois modos:

- busca por descrição, categoria, departamento, terminal e localização;
- lista visual recente, por campanha ou por área de trabalho.

O resultado mostra miniatura grande, descrição, departamento, localização, situação e data da última conferência. O operador pode abrir uma galeria ampliada antes de selecionar. Se houver itens parecidos, o app apresenta os candidatos lado a lado e exige confirmação fotográfica; não escolhe automaticamente por texto.

Na primeira versão, a comparação é visual e conduzida pelo operador. Não haverá reconhecimento automático de imagem como requisito para aceitar uma conferência. Uma futura busca por similaridade pode ajudar a encontrar candidatos, mas nunca substituirá a confirmação humana nem o vínculo do evento ao `itemId`.

### 4.3 Detalhe do item

O detalhe deve separar informação de ação:

- identificação: descrição, categoria, miniatura e conjunto de fotos de cadastro;
- responsabilidade: departamento e terminal;
- localização: texto livre e, futuramente, coordenada opcional;
- condição: bom, ruim e estados futuros configuráveis;
- evidências: fotos de cadastro e de conferência;
- linha do tempo local e remota;
- ações permitidas pelo servidor.

O usuário sempre vê um selo: **Sincronizado**, **Alteração pendente** ou **Conflito**.

### 4.4 Conferência

Conferência é uma operação própria, com foto obrigatória do item presente, com:

- data/hora do aparelho e data/hora recebida pelo servidor;
- usuário e dispositivo;
- situação observada;
- localização observada;
- uma ou mais fotos atuais obrigatórias;
- observação curta;
- resultado: encontrado, divergente, ausente ou não acessível.

Isso permite medir uma campanha de inventário sem transformar toda conferência em uma edição cadastral. A foto de confirmação fica vinculada ao evento, ao usuário, ao dispositivo e à campanha, preservando a evidência mesmo que a foto de cadastro seja substituída no futuro.

### 4.5 Fila de sincronização

Tela acessível sempre que houver pendências. Cada linha mostra a operação, item, horário e estado. Para erro permanente, o usuário pode tentar novamente, editar os dados ou descartar apenas a operação rejeitada; nunca apagar a fila inteira silenciosamente.

### 4.6 Configurações

Deve mostrar usuário, dispositivo, servidor, versão do app, última sincronização, uso de armazenamento, política de dados e botão de sair. A troca de servidor exige confirmação e deve separar filas por ambiente/conta.

## 5. Modelo offline-first

### 5.1 O que é cache

O catálogo local é apenas uma cópia do servidor. Deve conter `id`, `versao`, dados exibíveis, escopo do departamento e metadados de sincronização. A remoção de um item no servidor chega por um tombstone ou por uma lista de IDs removidos; não depender de baixar a lista completa para descobrir exclusões.

### 5.2 O que é fonte de verdade local

A fila de operações é durável. Cada operação possui:

```text
operationId (UUID)
tipo: CONFERENCIA | MOVIMENTACAO | CRIAR_ITEM | EDITAR_ITEM | FOTO
itemId ou clientItemId
payload validado
baseVersion do item
criadoEm, tentativas, ultimoErro
estado: PENDENTE | ENVIANDO | SINCRONIZADO | CONFLITO | REJEITADO
```

O app nunca altera silenciosamente uma operação já enviada. Retentativas usam o mesmo `operationId` e a API garante idempotência.

### 5.3 Limites offline

- Login inicial e troca de senha exigem conexão.
- Conferência e movimentação podem ser feitas offline.
- Exclusão não pode ser feita offline.
- Alteração cadastral pode ser habilitada offline somente após existir resolução de conflito; na primeira versão, exigir conexão.
- Foto pode ser capturada offline, comprimida localmente e enviada depois; a fila deve informar o espaço ocupado.
- O token local não é autorização permanente. O app pode abrir o catálogo em modo restrito quando expirado, mas não deve prometer que uma ação será aceita sem revalidação do servidor.

## 6. Sincronização com a API

O contrato deve ser versionado, por exemplo `/api/v1`.

### 6.1 Bootstrap

`GET /api/v1/mobile/bootstrap` retorna em uma resposta:

- usuário e permissões efetivas;
- departamentos autorizados;
- cursor de sincronização;
- configuração de estados e limites;
- versão mínima do app;
- itens iniciais paginados.

Isso elimina as chamadas antigas de setores/lotes e permite que o app saiba se precisa ser atualizado.

### 6.2 Pull incremental

`GET /api/v1/mobile/sync?cursor=...&limit=...` retorna itens criados/alterados, tombstones, novas versões de departamentos e próximo cursor. O cursor é emitido pelo servidor, não calculado pelo relógio do aparelho.

### 6.3 Push de operações

`POST /api/v1/mobile/operations` recebe no máximo um lote pequeno, por exemplo 50 operações. Cada resultado é individual:

```json
{
  "operationId": "uuid",
  "status": "applied | already_applied | conflict | rejected",
  "serverVersion": 18,
  "reason": null
}
```

O servidor valida tamanho, tipos, datas, permissões, versão-base e vínculo do dispositivo ao usuário. A unicidade de `operationId` deve estar no banco.

### 6.4 Conflitos

Conflito ocorre quando a versão-base enviada não é mais a atual. O servidor não deve aceitar “último pacote recebido” como regra geral. O app mostra o valor local, o valor atual do servidor e oferece:

- manter o servidor;
- reenviar uma nova decisão baseada no valor atual;
- marcar divergência para um supervisor.

Para conferência, a operação pode continuar válida mesmo que o cadastro tenha mudado, porque ela é um fato observado. Para movimentação de departamento, exigir decisão explícita quando houver conflito.

## 7. Fotos e evidências

Fotos devem ser tratadas como evidência operacional:

- comprimir no aparelho antes de enfileirar;
- guardar hash, tamanho, largura, altura e data;
- remover metadados EXIF que revelem informação desnecessária;
- usar upload autenticado e resumível quando possível;
- servir por endpoint autorizado ou URL temporária, nunca por pasta pública;
- aplicar limite por foto, item, usuário e dispositivo;
- limpar arquivos órfãos após falha.

Na primeira versão, a foto de confirmação será obrigatória para toda conferência. A foto de cadastro será obrigatória para criar um item e recomendada para qualquer item legado que ainda não possua referência visual. Uma futura política administrativa poderá exigir duas ou mais fotos para categorias específicas.

## 8. Segurança no dispositivo

- Guardar token em armazenamento seguro do sistema, não em uma tabela SQLite simples.
- Associar a fila ao `userId`, `tenant/departamento` e `environmentId`; logout deve impedir que outro usuário envie a fila anterior.
- Criptografar ou proteger o banco local conforme a capacidade do Expo/OS.
- Não registrar senha, token, endereço completo do servidor ou dados pessoais em logs de erro.
- Permitir revogação de dispositivo no web.
- Detectar versão mínima e bloquear versões incompatíveis com o contrato.
- Usar HTTPS com certificado confiável; não liberar “aceitar qualquer certificado”.

## 9. Contrato com o painel web

Web e mobile devem consumir os mesmos recursos de domínio: `Item`, `Departamento`, `Evento`, `Foto`, `Campanha` e `Operacao`. Nenhum cliente deve manter nomes paralelos como `setor`, `lote` e `departamento` para o mesmo conceito.

O web será responsável por:

- administração de usuários, permissões e dispositivos;
- cadastro de departamentos e configurações;
- revisão de conflitos e operações rejeitadas;
- criação/fechamento de campanhas;
- relatórios, exportações e auditoria;
- arquivamento/exclusão controlada.

O mobile será responsável por:

- execução rápida em campo;
- coleta de observação, foto e situação;
- operação com rede instável;
- acompanhamento da própria fila.

## 10. Campanha de inventário — evolução que torna o app útil

Uma campanha deve ser criada no web com departamento, período, equipe, exigência de foto e conjunto de itens. No mobile, o usuário vê somente sua campanha e seu progresso:

```text
120 itens atribuídos
84 conferidos
7 divergentes
3 ausentes
26 pendentes
```

Cada item é conferido uma vez por ciclo, mas pode ser reaberto por supervisor. O fechamento gera relatório e congela o resultado, mantendo correções posteriores como eventos novos.

## 11. Ordem de implementação

### Fase 1 — alinhar a base

1. Criar `/api/v1` e contrato OpenAPI.
2. Remover do app referências a setores, lotes, etiquetas, códigos e scanner.
3. Migrar SQLite para `departamentos`, `itens`, `operacoes`, `fotos_pendentes`, `sync_state` e `dispositivos`.
4. Corrigir autorização de exclusão no backend antes de liberar a nova versão.
5. Implementar bootstrap, pull incremental, push idempotente e limite de lote.

### Fase 2 — operação confiável

1. Tela inicial com estado de rede e fila.
2. Busca/lista/detalhe com catálogo fotográfico por `itemId`.
3. Conferência fotográfica offline.
4. Movimentação com `baseVersion` e conflitos.
5. Foto offline comprimida e upload posterior.
6. Token seguro, logout que isola fila e revogação de dispositivo.

### Fase 3 — controle operacional

1. Campanhas de inventário no web e mobile.
2. Divergências, ausências e revisão por supervisor.
3. Relatórios e indicadores.
4. Atualização obrigatória, telemetria sem dados sensíveis e testes de restauração/retentativa.

## 12. Critérios de aceite

- O app inicia sem rede e informa claramente o estado do catálogo.
- Uma movimentação feita offline permanece após fechar/reabrir o app.
- Reenviar o mesmo lote não duplica evento nem foto.
- Uma conta sem acesso ao departamento nunca consegue operar um item desse departamento, mesmo alterando a requisição manualmente.
- Um usuário desativado não consegue sincronizar depois que a sessão for revogada.
- Um conflito não sobrescreve silenciosamente a alteração de outra pessoa.
- O app não chama `/setores`, `/lotes`, não possui scanner e não envia campos de etiqueta/código.
- Uma conferência sem foto atual nunca é marcada como concluída.
- O operador consegue comparar foto de cadastro e foto atual antes de confirmar.
- O servidor limita lote, tamanho de foto e paginação.
- O web consegue consultar pendências, conflitos e auditoria de cada operação.
- Uma atualização de schema do app preserva operações offline não sincronizadas.

## Decisão final

A primeira entrega do novo mobile deve priorizar confiabilidade de sincronização, catálogo fotográfico, conferência com evidência e visibilidade da fila. Busca, edição rápida e relatórios entram depois que a operação offline e o contrato com o web estiverem estáveis. A foto de confirmação deve ser tratada como parte do evento de inventário, porque é ela que permite revisar posteriormente se o item realmente foi visto no local.
