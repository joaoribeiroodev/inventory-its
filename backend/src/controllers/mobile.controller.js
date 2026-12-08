// Fase 1 da reformulação do app mobile (ver
// docs/construcao_app_mobile.md, §6) — contrato novo e versionado em
// /api/v1/mobile/*, pensado pro app offline-first: uma chamada de
// bootstrap, um pull incremental por cursor (em vez de "baixar tudo
// de novo") e um push idempotente de operações (em vez do formato
// antigo de /eventos/sync, que não tinha baseVersion nem suportava
// mais de um tipo de operação).
//
// Os recursos de domínio continuam sendo os mesmos do painel web
// (Item, Departamento, EventoMovimentacao, Foto — ver itens.controller.js
// e eventos.controller.js) — este arquivo não duplica essa lógica, só
// empacota pro formato que o app mobile precisa.
const crypto = require('crypto');
const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { parseId } = require('../utils/parseId');
const { registrarEvento } = require('../utils/logger');
const { temVisaoGlobal, filtroDepartamento, filtroTerminal, podeOperarDepartamento, podeOperarTerminal, departamentosDoUsuario } = require('../utils/escopoAcesso');
const { SITUACOES_VALIDAS, TERMINAIS_VALIDOS, comFotosAssinadas } = require('./itens.controller');
const { TIPOS_ACEITOS, LIMITE_TAMANHO_FOTO_BYTES } = require('../utils/uploadFotos');
const { recomputarCacheItem } = require('./eventos.controller');

// Versão mínima do app que esse contrato ainda aceita (ver
// docs/construcao_app_mobile.md §4.6/§8: "detectar versão mínima e
// bloquear versões incompatíveis"). Fase 1 só PUBLICA esse número no
// bootstrap — o app novo é quem ainda vai nascer; a aplicação real do
// bloqueio é trabalho de Fase 2/3, quando já existir um app em campo
// rodando essa versão pra comparar.
const VERSAO_MINIMA_APP = process.env.MOBILE_VERSAO_MINIMA || '1.0.0';

const LIMITE_PADRAO_MOBILE = 200;
const LIMITE_MAXIMO_MOBILE = 500;
const LIMITE_LOTE_OPERACOES = 50; // ver docs/construcao_app_mobile.md §6.3

function limiteMobile(valorQuery) {
    const valor = Number.parseInt(valorQuery, 10);
    if (!Number.isFinite(valor) || valor <= 0) return LIMITE_PADRAO_MOBILE;
    return Math.min(valor, LIMITE_MAXIMO_MOBILE);
}

const EPOCH_ISO = new Date(0).toISOString();

// Cursor opaco (base64 de um JSON) com DOIS ponteiros independentes:
// "it"/"iid" pro avanço em itens (atualizadoEm, id) e "rt" pro avanço
// em tombstones (itens_removidos.removidoEm). São duas tabelas
// diferentes evoluindo em taxas diferentes, então não dá pra
// expressar os dois com um único ponteiro de tempo — ver
// docs/construcao_app_mobile.md §5.1/§6.2 ("o cursor é emitido pelo
// servidor, não calculado pelo relógio do aparelho": por isso é
// opaco, o app só devolve o que recebeu, nunca constrói um.
function decodificarCursor(cursorBruto) {
    if (!cursorBruto) {
        return { it: EPOCH_ISO, iid: '0', rt: EPOCH_ISO };
    }
    try {
        const json = Buffer.from(String(cursorBruto), 'base64').toString('utf8');
        const dados = JSON.parse(json);
        return {
            it: typeof dados.it === 'string' ? dados.it : EPOCH_ISO,
            iid: typeof dados.iid === 'string' ? dados.iid : '0',
            rt: typeof dados.rt === 'string' ? dados.rt : EPOCH_ISO,
        };
    } catch {
        // Cursor corrompido/adulterado — trata como "do início". Não é
        // um dado sensível nem autorização, só um ponteiro de posição;
        // pior caso é o app rebaixar e receber itens repetidos (o
        // upsert local do app já é idempotente por id).
        return { it: EPOCH_ISO, iid: '0', rt: EPOCH_ISO };
    }
}

function codificarCursor(cursor) {
    return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64');
}

// Monta a página de itens + tombstones a partir de um cursor —
// reaproveitado tanto pelo bootstrap (cursor inicial, do zero) quanto
// pelo pull incremental (cursor recebido do app).
async function montarPagina(usuario, cursorBruto, limiteBruto) {
    const cursor = decodificarCursor(cursorBruto);
    const limite = limiteMobile(limiteBruto);

    const itens = await prisma.item.findMany({
        where: {
            ...filtroDepartamento(usuario),
            // Achado do usuário 08/12/2026: operador só deve enxergar
            // (e, mais abaixo, só pode cadastrar/conferir) item do seu
            // próprio terminal — sem isso, o app mostrava item de
            // qualquer terminal do mesmo departamento, mesmo que a
            // tentativa de conferir desse 403 depois (ver
            // aplicarConferencia()). itens_removidos não tem coluna de
            // terminal (ver schema.sql), então esse filtro só se aplica
            // aqui, nunca na consulta de tombstones abaixo.
            ...filtroTerminal(usuario),
            OR: [
                { atualizadoEm: { gt: new Date(cursor.it) } },
                { atualizadoEm: new Date(cursor.it), id: { gt: BigInt(cursor.iid) } },
            ],
        },
        include: { departamento: true, fotos: true },
        orderBy: [{ atualizadoEm: 'asc' }, { id: 'asc' }],
        take: limite,
    });

    const removidos = await prisma.itemRemovido.findMany({
        where: {
            ...filtroDepartamento(usuario, 'departamentoId'),
            removidoEm: { gt: new Date(cursor.rt) },
        },
        orderBy: { removidoEm: 'asc' },
        take: limite,
    });

    const proximoCursor = {
        it: itens.length > 0 ? itens[itens.length - 1].atualizadoEm.toISOString() : cursor.it,
        iid: itens.length > 0 ? itens[itens.length - 1].id.toString() : cursor.iid,
        rt: removidos.length > 0 ? removidos[removidos.length - 1].removidoEm.toISOString() : cursor.rt,
    };

    return {
        itens: itens.map(comFotosAssinadas),
        removidos: removidos.map((r) => ({ id: r.id.toString(), departamentoId: r.departamentoId.toString() })),
        cursor: codificarCursor(proximoCursor),
        // Sinaliza se provavelmente há mais itens imediatamente
        // disponíveis (atingiu o teto do lote) — o app decide se já
        // busca a próxima página ou espera o próximo ciclo de sync.
        temMais: itens.length === limite || removidos.length === limite,
    };
}

// GET /api/v1/mobile/bootstrap — ver docs/construcao_app_mobile.md §6.1.
// Resposta única com tudo que o app precisa pra começar a operar
// offline sem chamadas separadas de setor/lote (que nem existem mais).
const bootstrap = asyncHandler(async (req, res) => {
    const departamentos = await prisma.departamento.findMany({
        where: temVisaoGlobal(req.usuario)
            ? { ativo: true }
            : { ativo: true, id: { in: departamentosDoUsuario(req.usuario).map((id) => BigInt(id)) } },
        select: { id: true, nome: true },
        orderBy: { nome: 'asc' },
    });

    const pagina = await montarPagina(req.usuario, null, req.query.limit);

    res.json({
        usuario: {
            id: req.usuario.id,
            nome: req.usuario.nome,
            papel: req.usuario.papel,
            // Já vinha no login (auth.controller.js) mas faltava aqui —
            // o app usa isso pra travar/preencher o campo terminal na
            // tela de cadastro de item (ver ItemFormScreen.js).
            terminal: req.usuario.terminal,
            departamentoIds: req.usuario.departamentoIds,
        },
        departamentos,
        configuracao: {
            situacoesValidas: SITUACOES_VALIDAS,
            terminaisValidos: TERMINAIS_VALIDOS,
            limiteLoteOperacoes: LIMITE_LOTE_OPERACOES,
            fotoTiposAceitos: TIPOS_ACEITOS,
            fotoTamanhoMaximoBytes: LIMITE_TAMANHO_FOTO_BYTES,
        },
        versaoMinimaApp: VERSAO_MINIMA_APP,
        itensIniciais: pagina.itens,
        removidos: pagina.removidos,
        cursor: pagina.cursor,
        temMais: pagina.temMais,
    });
});

// GET /api/v1/mobile/sync?cursor=...&limit=... — ver
// docs/construcao_app_mobile.md §6.2. Pull incremental: só o que
// mudou (ou sumiu) desde o cursor que o PRÓPRIO servidor emitiu da
// última vez — nunca a partir do relógio do aparelho.
const sync = asyncHandler(async (req, res) => {
    const pagina = await montarPagina(req.usuario, req.query.cursor, req.query.limit);
    res.json({
        itens: pagina.itens,
        removidos: pagina.removidos,
        cursor: pagina.cursor,
        temMais: pagina.temMais,
    });
});

// Aplica uma operação MOVIMENTACAO (o único tipo com suporte offline
// completo nesta Fase 1 — ver docs/construcao_app_mobile.md §5.3:
// CONFERENCIA com foto é Fase 2; CRIAR_ITEM/EDITAR_ITEM offline exige
// resolução de conflito que ainda não existe, então continuam só
// online por PUT/POST /itens normais, fora deste endpoint).
async function aplicarMovimentacao({ usuario, dispositivo, operacao }) {
    const { operationId, itemId, baseVersion, payload = {} } = operacao;
    const { departamentoNovoId, situacaoNova, localizacaoNova, observacao } = payload;

    if (!itemId || baseVersion === undefined || baseVersion === null) {
        return { operationId, status: 'rejected', motivo: 'itemId e baseVersion são obrigatórios' };
    }
    if (situacaoNova && !SITUACOES_VALIDAS.includes(situacaoNova)) {
        return { operationId, status: 'rejected', motivo: 'situação inválida' };
    }

    let itemIdValido;
    try {
        itemIdValido = parseId(itemId, 'itemId');
    } catch {
        return { operationId, status: 'rejected', motivo: 'itemId inválido' };
    }

    const item = await prisma.item.findUnique({ where: { id: itemIdValido } });
    if (!item) {
        return { operationId, status: 'rejected', motivo: 'item não encontrado' };
    }
    if (!podeOperarDepartamento(usuario, item.departamentoId)) {
        return { operationId, status: 'rejected', motivo: 'sem acesso ao departamento do item' };
    }
    // Achado do usuário 08/12/2026: sem isso, movimentação era uma
    // segunda porta dos fundos pra restrição de terminal (a primeira,
    // PUT /itens/:id, já foi fechada em itens.controller.js#atualizar)
    // — um operador não podia cadastrar nem conferir item de outro
    // terminal, mas podia agir sobre ele via MOVIMENTACAO, já que só o
    // departamento era checado aqui. Essa operação não altera o
    // terminal do item (payload não tem esse campo — ver comentário
    // da função), só bloqueia agir sobre item fora do terminal do
    // usuário.
    if (!podeOperarTerminal(usuario, item.terminal)) {
        return { operationId, status: 'rejected', motivo: 'sem acesso ao terminal do item' };
    }

    let departamentoNovoIdValido = null;
    if (departamentoNovoId) {
        departamentoNovoIdValido = parseId(departamentoNovoId, 'departamentoNovoId');
        if (!podeOperarDepartamento(usuario, departamentoNovoIdValido)) {
            return { operationId, status: 'rejected', motivo: 'sem acesso ao departamento de destino' };
        }
        const departamentoExiste = await prisma.departamento.findUnique({ where: { id: departamentoNovoIdValido } });
        if (!departamentoExiste) {
            return { operationId, status: 'rejected', motivo: 'departamento de destino não existe mais' };
        }
    }

    // Conflito otimista (ver docs/construcao_app_mobile.md §6.4): a
    // versão que o app viu por último não é mais a versão atual do
    // item — alguém (web, outro dispositivo) mudou o item nesse meio
    // tempo. Não aceitamos "o último que chegou" como regra geral;
    // devolvemos o estado atual pro app decidir o que fazer.
    if (Number(baseVersion) !== item.versao) {
        return {
            operationId,
            status: 'conflict',
            serverVersion: item.versao,
            itemAtual: comFotosAssinadas(item),
        };
    }

    const itemAtualizado = await prisma.$transaction(async (tx) => {
        await tx.eventoMovimentacao.create({
            data: {
                uuidEvento: operationId,
                itemId: item.id,
                usuarioId: BigInt(usuario.id),
                dispositivoId: dispositivo.id,
                departamentoAnteriorId: item.departamentoId,
                departamentoNovoId: departamentoNovoIdValido,
                localizacaoAnteriorTexto: item.localizacaoFisica,
                localizacaoNovaTexto: localizacaoNova !== undefined ? (localizacaoNova?.trim() || null) : null,
                situacaoAnterior: item.situacaoAtual,
                situacaoNova: situacaoNova ?? null,
                observacao: observacao ?? null,
                timestampEvento: new Date(),
            },
        });

        await tx.item.update({ where: { id: item.id }, data: { versao: { increment: 1 } } });
        await recomputarCacheItem(tx, item.id);

        return tx.item.findUnique({ where: { id: item.id } });
    });

    return { operationId, status: 'applied', serverVersion: itemAtualizado.versao };
}

const RESULTADOS_CONFERENCIA_VALIDOS = ['encontrado', 'divergente', 'ausente', 'nao_acessivel'];

// Aplica uma operação CONFERENCIA — Fase 2 (ver
// docs/construcao_app_mobile.md §4.4/§7). Diferente de MOVIMENTACAO,
// isso NÃO checa baseVersion: conferência é um fato observado pelo
// operador, continua válida mesmo que o cadastro tenha mudado nesse
// meio tempo (ver §6.4, "para conferência, a operação pode continuar
// válida mesmo que o cadastro tenha mudado") — e também não altera o
// cadastro do item por si só (isso é uma MOVIMENTACAO separada, se o
// operador decidir agir sobre o que viu).
//
// Pré-requisito: a(s) foto(s) de confirmação já foram enviadas por
// POST /itens/:id/fotos ANTES desta operação chegar (ver §7: "usar
// upload autenticado e resumível" — o envelope de operações é só
// JSON, a foto em si nunca viaja aqui) — o app mobile só manda essa
// operação depois que todas as fotos locais tiverem um fotoId do
// servidor (ver syncService.js no app).
async function aplicarConferencia({ usuario, dispositivo, operacao }) {
    const { operationId, itemId, payload = {} } = operacao;
    const { resultado, situacaoObservada, localizacaoObservada, observacao, fotoIds, campanhaId, quantidadeObservada } = payload;

    if (!RESULTADOS_CONFERENCIA_VALIDOS.includes(resultado)) {
        return { operationId, status: 'rejected', motivo: 'resultado de conferência inválido' };
    }
    if (situacaoObservada && !SITUACOES_VALIDAS.includes(situacaoObservada)) {
        return { operationId, status: 'rejected', motivo: 'situação observada inválida' };
    }
    // Quantidade observada (achado do usuário 04/12/2026 — ver
    // Item.quantidade/Conferencia.quantidadeObservada no schema):
    // opcional, só pra itens com quantidade > 1; quando informada,
    // precisa ser um inteiro >= 0 (zero é válido — "nenhuma unidade
    // encontrada", diferente de simplesmente não informar o campo).
    let quantidadeObservadaValida = null;
    if (quantidadeObservada !== undefined && quantidadeObservada !== null) {
        quantidadeObservadaValida = Number.parseInt(quantidadeObservada, 10);
        if (!Number.isInteger(quantidadeObservadaValida) || quantidadeObservadaValida < 0) {
            return { operationId, status: 'rejected', motivo: 'quantidadeObservada inválida' };
        }
    }
    if (!Array.isArray(fotoIds) || fotoIds.length === 0) {
        // Ver §4.4: "foto obrigatória do item presente" / critério de
        // aceite: "uma conferência sem foto atual nunca é marcada como
        // concluída".
        return { operationId, status: 'rejected', motivo: 'conferência exige ao menos uma foto de confirmação' };
    }

    let itemIdValido;
    try {
        itemIdValido = parseId(itemId, 'itemId');
    } catch {
        return { operationId, status: 'rejected', motivo: 'itemId inválido' };
    }

    const item = await prisma.item.findUnique({ where: { id: itemIdValido } });
    if (!item) {
        return { operationId, status: 'rejected', motivo: 'item não encontrado' };
    }
    if (!podeOperarDepartamento(usuario, item.departamentoId)) {
        return { operationId, status: 'rejected', motivo: 'sem acesso ao departamento do item' };
    }
    // Achado do usuário 08/12/2026: além do departamento, operador(a)
    // só pode conferir item do seu próprio terminal atribuído (ver
    // escopoAcesso.js#podeOperarTerminal) — demais papéis não são
    // restritos por terminal.
    if (!podeOperarTerminal(usuario, item.terminal)) {
        return { operationId, status: 'rejected', motivo: 'sem acesso ao terminal do item' };
    }

    // Fase 3 (doc §10): conferência feita dentro de uma campanha de
    // inventário — opcional (uma conferência avulsa, fora de
    // campanha, continua válida como na Fase 2).
    let campanhaIdValido = null;
    if (campanhaId !== undefined && campanhaId !== null) {
        try {
            campanhaIdValido = parseId(campanhaId, 'campanhaId');
        } catch {
            return { operationId, status: 'rejected', motivo: 'campanhaId inválido' };
        }
        const campanha = await prisma.campanha.findUnique({ where: { id: campanhaIdValido } });
        if (!campanha) {
            return { operationId, status: 'rejected', motivo: 'campanha não encontrada' };
        }
        if (campanha.status !== 'aberta') {
            return { operationId, status: 'rejected', motivo: 'campanha já foi fechada' };
        }
        if (!temVisaoGlobal(usuario)) {
            const naEquipe = await prisma.campanhaEquipe.findUnique({
                where: { campanhaId_usuarioId: { campanhaId: campanhaIdValido, usuarioId: BigInt(usuario.id) } },
            });
            if (!naEquipe) {
                return { operationId, status: 'rejected', motivo: 'você não faz parte da equipe desta campanha' };
            }
        }
        const itemNaCampanha = await prisma.campanhaItem.findUnique({
            where: { campanhaId_itemId: { campanhaId: campanhaIdValido, itemId: item.id } },
        });
        if (!itemNaCampanha) {
            return { operationId, status: 'rejected', motivo: 'este item não está atribuído a esta campanha' };
        }
    }

    let fotoIdsValidos;
    try {
        fotoIdsValidos = fotoIds.map((id) => parseId(id, 'fotoId'));
    } catch {
        return { operationId, status: 'rejected', motivo: 'fotoIds inválidos' };
    }

    const fotos = await prisma.foto.findMany({ where: { id: { in: fotoIdsValidos } } });
    if (fotos.length !== fotoIdsValidos.length) {
        return { operationId, status: 'rejected', motivo: 'uma ou mais fotos informadas não existem' };
    }
    const fotoInvalida = fotos.find(
        (f) =>
            f.itemId !== item.id ||
            f.tipo !== 'confirmacao' ||
            f.usuarioId?.toString() !== String(usuario.id) ||
            f.conferenciaId !== null
    );
    if (fotoInvalida) {
        // Cobre em um único resultado: foto de outro item, foto de
        // cadastro (não confirmação), foto enviada por outro usuário/
        // dispositivo, e foto já vinculada a outra conferência (não
        // pode ser reaproveitada — cada conferência tem sua própria
        // evidência).
        return { operationId, status: 'rejected', motivo: 'uma ou mais fotos não podem ser usadas nesta conferência' };
    }

    const conferencia = await prisma.$transaction(async (tx) => {
        const criada = await tx.conferencia.create({
            data: {
                uuidOperacao: operationId,
                itemId: item.id,
                usuarioId: BigInt(usuario.id),
                dispositivoId: dispositivo.id,
                resultado,
                situacaoObservada: situacaoObservada ?? null,
                localizacaoObservada: localizacaoObservada?.trim() || null,
                observacao: observacao ?? null,
                quantidadeObservada: quantidadeObservadaValida,
                timestampEvento: new Date(),
            },
        });
        await tx.foto.updateMany({
            where: { id: { in: fotoIdsValidos } },
            data: { conferenciaId: criada.id },
        });
        if (campanhaIdValido) {
            // Mapeamento de ResultadoConferencia -> StatusCampanhaItem —
            // ver comentário do enum em schema.prisma ("nao_acessivel"
            // vira "divergente": precisa de revisão antes de fechar).
            const statusCampanhaItem =
                resultado === 'encontrado' ? 'conferido' : resultado === 'ausente' ? 'ausente' : 'divergente';
            await tx.campanhaItem.updateMany({
                where: { campanhaId: campanhaIdValido, itemId: item.id },
                data: { status: statusCampanhaItem, conferenciaId: criada.id },
            });
        }
        return criada;
    });

    registrarEvento({
        nivel: resultado === 'encontrado' ? 'sucesso' : 'aviso',
        origem: 'app',
        acao: 'conferencia_item',
        mensagem: `${usuario.nome} conferiu o item "${item.descricao}" (resultado: ${resultado})`,
        usuarioId: usuario.id,
        usuarioNome: usuario.nome,
        rota: 'POST /api/v1/mobile/operations (CONFERENCIA)',
    });

    // serverVersion aqui é só informativo (o item em si não muda) —
    // mantido no retorno pra consistência de formato com os outros
    // tipos de operação.
    return { operationId, status: 'applied', serverVersion: item.versao, conferenciaId: conferencia.id.toString() };
}

// POST /api/v1/mobile/operations — ver docs/construcao_app_mobile.md
// §6.3. Envelope genérico (operationId/tipo/baseVersion) com
// idempotência garantida pela tabela operacoes_mobile (operation_id é
// chave primária — reenviar a mesma operação nunca aplica de novo).
const operations = asyncHandler(async (req, res) => {
    const inicioMs = Date.now(); // ver telemetria no fim da função (§8)
    const { dispositivoIdentificador, operacoes } = req.body;

    if (!dispositivoIdentificador || !Array.isArray(operacoes)) {
        return res.status(400).json({ erro: 'Informe dispositivoIdentificador e um array de operacoes' });
    }
    if (operacoes.length > LIMITE_LOTE_OPERACOES) {
        return res.status(400).json({
            erro: `Lote excede o limite de ${LIMITE_LOTE_OPERACOES} operações por chamada — envie em lotes menores`,
        });
    }

    // Mesmo vínculo dispositivo-usuário do /eventos/sync legado (ver
    // eventos.controller.js) — reaproveitado aqui porque a regra é a
    // mesma: um identificador de dispositivo não pode ser reusado por
    // outro usuário silenciosamente.
    const dispositivoExistente = await prisma.dispositivo.findUnique({ where: { identificador: dispositivoIdentificador } });
    if (dispositivoExistente && dispositivoExistente.usuarioId.toString() !== String(req.usuario.id)) {
        return res.status(403).json({
            erro: 'Esse dispositivo já está registrado para outro usuário — faça logout/login novamente no app',
        });
    }
    const dispositivo = await prisma.dispositivo.upsert({
        where: { identificador: dispositivoIdentificador },
        update: { ultimaSincronizacaoEm: new Date() },
        create: {
            identificador: dispositivoIdentificador,
            usuarioId: BigInt(req.usuario.id),
            ultimaSincronizacaoEm: new Date(),
        },
    });

    const resultados = [];

    for (const operacao of operacoes) {
        const { operationId, tipo } = operacao ?? {};

        if (!operationId || typeof operationId !== 'string' || operationId.length !== 36) {
            resultados.push({ operationId: operationId ?? null, status: 'rejected', motivo: 'operationId inválido (esperado UUID)' });
            continue;
        }
        if (!tipo) {
            resultados.push({ operationId, status: 'rejected', motivo: 'tipo é obrigatório' });
            continue;
        }

        try {
            const jaProcessada = await prisma.operacaoMobile.findUnique({ where: { operationId } });
            if (jaProcessada) {
                resultados.push({
                    operationId,
                    // "applied" já processada vira "already_applied" ao
                    // reenviar — ver docs/construcao_app_mobile.md §6.3;
                    // conflict/rejected são sempre devolvidos como estão,
                    // já que são decisões finais, não uma aplicação que
                    // possa "já ter acontecido".
                    status: jaProcessada.status === 'applied' ? 'already_applied' : jaProcessada.status,
                    serverVersion: jaProcessada.serverVersion ?? undefined,
                    motivo: jaProcessada.motivo ?? undefined,
                });
                continue;
            }

            let resultado;
            if (tipo === 'MOVIMENTACAO') {
                resultado = await aplicarMovimentacao({ usuario: req.usuario, dispositivo, operacao });
            } else if (tipo === 'CONFERENCIA') {
                resultado = await aplicarConferencia({ usuario: req.usuario, dispositivo, operacao });
            } else {
                // CRIAR_ITEM/EDITAR_ITEM/FOTO: contrato já aceita o
                // envelope, mas a aplicação desses tipos é Fase 3 (ver
                // docs/construcao_app_mobile.md, Ordem de implementação)
                // — rejeitamos de forma explícita em vez de fingir que
                // foi aplicado.
                resultado = { operationId, status: 'rejected', motivo: `tipo "${tipo}" ainda não suportado nesta versão da API` };
            }

            await prisma.operacaoMobile.create({
                data: {
                    operationId,
                    dispositivoId: dispositivo.id,
                    usuarioId: BigInt(req.usuario.id),
                    tipo: String(tipo).slice(0, 30),
                    itemId: operacao.itemId ? parseId(operacao.itemId, 'itemId') : null,
                    status: resultado.status,
                    serverVersion: resultado.serverVersion ?? null,
                    motivo: resultado.motivo ?? null,
                },
            });

            resultados.push(resultado);
        } catch (err) {
            console.error('[mobile.operations] falha ao processar operação', operationId, err);
            resultados.push({ operationId, status: 'rejected', motivo: 'falha inesperada ao processar operação' });
        }
    }

    const rejeitadas = resultados.filter((r) => r.status === 'rejected').length;
    const aplicadas = resultados.filter((r) => r.status === 'applied').length;
    const conflitos = resultados.filter((r) => r.status === 'conflict').length;

    // Telemetria (Fase 3, doc §8: "telemetria sem dados sensíveis") —
    // só contadores e metadados técnicos, nunca o conteúdo das
    // operações em si (isso já vai pro log de eventos acima, que tem
    // retenção/acesso diferentes). Best-effort: uma falha aqui não
    // pode derrubar a resposta da sincronização.
    prisma.telemetriaMobile
        .create({
            data: {
                dispositivoId: dispositivo.id,
                appVersion: req.headers['x-app-version']?.slice(0, 20) ?? null,
                totalOperacoes: operacoes.length,
                aplicadas,
                conflitos,
                rejeitadas,
                duracaoMs: Date.now() - inicioMs,
            },
        })
        .catch((err) => console.error('[telemetria] falha ao registrar', err));

    registrarEvento({
        nivel: rejeitadas > 0 ? 'aviso' : 'sucesso',
        origem: 'app',
        acao: 'sincronizar_operacoes_mobile',
        mensagem: `Sincronização mobile do dispositivo "${dispositivoIdentificador}": ${aplicadas} operação(ões) aplicada(s)${
            rejeitadas > 0 ? `, ${rejeitadas} rejeitada(s)` : ''
        } (${operacoes.length} no total)`,
        detalhes: rejeitadas > 0 ? JSON.stringify(resultados.filter((r) => r.status === 'rejected')) : null,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: 'POST /api/v1/mobile/operations',
    });

    res.json({ resultados });
});


// GET /api/v1/mobile/campanha-atual — ver docs/construcao_app_mobile.md
// §4.1/§10. Devolve a(s) campanha(s) abertas em que o usuário logado
// está na equipe, com os itens atribuídos e o progresso nos 4 baldes
// que a tela "Início" mostra (120 atribuídos / 84 conferidos / 7
// divergentes / 3 ausentes / 26 pendentes). Na prática o app só
// precisa de uma campanha por vez pra mostrar na Início — se o
// usuário estiver em mais de uma campanha aberta, devolvemos todas e
// o app decide (hoje: mostra a mais recente).
const campanhaAtual = asyncHandler(async (req, res) => {
    const campanhas = await prisma.campanha.findMany({
        where: {
            status: 'aberta',
            equipe: { some: { usuarioId: BigInt(req.usuario.id) } },
        },
        orderBy: { criadoEm: 'desc' },
        include: {
            departamento: { select: { id: true, nome: true } },
            itens: {
                include: { item: { select: { id: true, descricao: true, localizacaoFisica: true, quantidade: true } } },
            },
        },
    });

    const resposta = campanhas.map((c) => {
        const porStatus = { pendente: 0, conferido: 0, divergente: 0, ausente: 0 };
        for (const ci of c.itens) porStatus[ci.status]++;

        return {
            id: c.id.toString(),
            titulo: c.titulo,
            departamento: { id: c.departamento.id.toString(), nome: c.departamento.nome },
            periodoInicio: c.periodoInicio,
            periodoFim: c.periodoFim,
            exigeFoto: c.exigeFoto,
            totalItens: c.itens.length,
            progresso: porStatus,
            // Só os pendentes vão pra lista — é isso que o app usa pra
            // montar a fila de itens a conferir nesta campanha (ver
            // §4.4). Itens já resolvidos aparecem só nos números acima.
            itensPendentes: c.itens
                .filter((ci) => ci.status === 'pendente')
                .map((ci) => ({
                    itemId: ci.item.id.toString(),
                    descricao: ci.item.descricao,
                    localizacaoFisica: ci.item.localizacaoFisica,
                    quantidade: ci.item.quantidade,
                })),
        };
    });

    res.json({ campanhas: resposta });
});

module.exports = { bootstrap, sync, operations, campanhaAtual, VERSAO_MINIMA_APP };
