const bcrypt = require('bcryptjs');
const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { parseId } = require('../utils/parseId');
const { registrarEvento } = require('../utils/logger');
const { ROTULOS_TERMINAL } = require('../utils/terminal');
const { temVisaoGlobal, departamentosDoUsuario } = require('../utils/escopoAcesso');

// Todas as rotas deste controller são restritas a admin
// (ver middleware autorizar('admin') nas rotas), EXCETO listarEquipe
// (ver rota própria em usuarios.routes.js) — usada pra montar a
// equipe de uma campanha de inventário (Fase 3, ver campanhas
// page no painel web), aberta também a gerência/supervisor.

// Reformulação 02/12/2026 — hierarquia de 5 papéis (ver
// schema.prisma/proposta de reformulação pro detalhe de cada um):
//   admin       -> controla todo o sistema
//   gerencia    -> acesso privilegiado, restrito ao(s) departamento(s)
//                  atribuído(s) (igual supervisor; ver PAPEIS_COM_DEPARTAMENTO)
//   supervisor  -> um ou mais departamentos
//   encarregado -> um ou mais departamentos, um pouco mais limitado
//   operador    -> um ou mais departamentos, só operacional
const PAPEIS_VALIDOS = ['admin', 'gerencia', 'supervisor', 'encarregado', 'operador'];
const TERMINAIS_VALIDOS = Object.keys(ROTULOS_TERMINAL);
// Rótulos legíveis do papel — usados só para compor a mensagem de log
// de atualizar_usuario (ver mais abaixo); o espelho no frontend é
// web/src/app/usuarios/page.js.
const ROTULOS_PAPEL = {
    admin: 'Admin (TI)',
    gerencia: 'Gerência',
    supervisor: 'Supervisor(a)',
    encarregado: 'Encarregado(a)',
    operador: 'Operador(a)',
};
// Papéis que precisam de pelo menos um departamento atribuído — só
// admin tem visão global pelo papel (ver usuarios_departamentos no
// schema: só admin não ganha linha lá). Gerência mudou em
// 03/12/2026: deixou de ter visão global e passou a precisar de
// departamento(s) atribuído(s), igual supervisor/encarregado/operador.
const PAPEIS_COM_DEPARTAMENTO = ['gerencia', 'supervisor', 'encarregado', 'operador'];

function paraResposta(usuario) {
    return {
        id: usuario.id,
        nome: usuario.nome,
        usuario: usuario.usuario,
        matricula: usuario.matricula,
        email: usuario.email,
        papel: usuario.papel,
        terminal: usuario.terminal,
        ativo: usuario.ativo,
        ultimoLoginEm: usuario.ultimoLoginEm,
        criadoEm: usuario.criadoEm,
        departamentos: (usuario.departamentos ?? []).map((ud) => ud.departamento ?? ud),
    };
}

const listar = asyncHandler(async (req, res) => {
    const usuarios = await prisma.usuario.findMany({
        select: {
            id: true,
            nome: true,
            usuario: true,
            matricula: true,
            email: true,
            papel: true,
            terminal: true,
            ativo: true,
            ultimoLoginEm: true,
            criadoEm: true,
            departamentos: { include: { departamento: true } },
        },
        orderBy: { nome: 'asc' },
    });
    res.json(usuarios.map((u) => paraResposta({ ...u, departamentos: u.departamentos.map((d) => d.departamento) })));
});

const criar = asyncHandler(async (req, res) => {
    const { nome, usuario: nomeDeUsuario, matricula, email, senha, papel, terminal, departamentoIds } = req.body;

    if (!nome || !nomeDeUsuario || !email || !senha) {
        return res.status(400).json({ erro: 'Nome, usuário, email e senha são obrigatórios' });
    }
    if (senha.length < 6) {
        return res.status(400).json({ erro: 'A senha precisa ter pelo menos 6 caracteres' });
    }
    if (papel !== undefined && !PAPEIS_VALIDOS.includes(papel)) {
        return res.status(400).json({ erro: 'Papel inválido' });
    }
    if (!terminal || !TERMINAIS_VALIDOS.includes(terminal)) {
        return res.status(400).json({ erro: 'Terminal é obrigatório' });
    }

    const papelFinal = papel ?? 'operador';
    const idsDepartamentos = Array.isArray(departamentoIds) ? departamentoIds.map((id) => parseId(id, 'departamentoId')) : [];

    if (PAPEIS_COM_DEPARTAMENTO.includes(papelFinal) && idsDepartamentos.length === 0) {
        return res.status(400).json({ erro: 'Esse papel precisa de pelo menos um departamento' });
    }

    const senhaHash = await bcrypt.hash(senha, 10);

    let usuario;
    try {
        usuario = await prisma.usuario.create({
            data: {
                nome,
                usuario: nomeDeUsuario.trim(),
                matricula: matricula?.trim() || null,
                email,
                senhaHash,
                papel: papelFinal,
                terminal,
                departamentos: {
                    create: idsDepartamentos.map((departamentoId) => ({ departamentoId })),
                },
            },
            include: { departamentos: { include: { departamento: true } } },
        });
    } catch (err) {
        // P2002 = violação de unique (email, usuario OU matricula já
        // cadastrados) — devolve 409 em vez do 500 genérico do
        // errorHandler, pra tela mostrar uma mensagem que faz sentido
        // pra quem tá cadastrando.
        if (err.code === 'P2002') {
            const mensagem = err.meta?.target?.includes('matricula')
                ? 'Essa matrícula já está em uso'
                : err.meta?.target?.includes('usuario')
                    ? 'Esse usuário já está em uso'
                    : 'Esse email já está em uso';
            registrarEvento({
                nivel: 'erro',
                origem: req.origemCliente,
                acao: 'criar_usuario',
                mensagem: `Falha ao criar usuário "${nome}": ${mensagem}`,
                usuarioId: req.usuario.id,
                usuarioNome: req.usuario.nome,
                rota: 'POST /usuarios',
            });
            return res.status(409).json({ erro: mensagem });
        }
        throw err;
    }

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'criar_usuario',
        mensagem: `${req.usuario.nome} cadastrou o usuário "${usuario.nome}" (${usuario.papel})`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: 'POST /usuarios',
    });

    res.status(201).json(paraResposta({ ...usuario, departamentos: usuario.departamentos.map((d) => d.departamento) }));
});

const atualizar = asyncHandler(async (req, res) => {
    const { nome, usuario: nomeDeUsuario, matricula, email, papel, terminal, ativo, senha, departamentoIds } = req.body;
    const alvoId = parseId(req.params.id);

    // Achado do usuário 09/12/2026: email virou editável — antes só
    // dava pra definir na criação, e o painel nem mandava esse campo
    // pro PUT (o input ficava disabled). Continua obrigatório (é
    // usado pra entrar no sistema, ver criar() acima), então só
    // valida formato/vazio quando o campo VEM no corpo — undefined
    // continua significando "não mexeu nisso".
    if (email !== undefined && !email?.trim()) {
        return res.status(400).json({ erro: 'Email não pode ficar vazio' });
    }
    if (papel !== undefined && !PAPEIS_VALIDOS.includes(papel)) {
        return res.status(400).json({ erro: 'Papel inválido' });
    }
    if (terminal !== undefined && !TERMINAIS_VALIDOS.includes(terminal)) {
        return res.status(400).json({ erro: 'Terminal inválido' });
    }
    if (senha && senha.length < 6) {
        return res.status(400).json({ erro: 'A senha precisa ter pelo menos 6 caracteres' });
    }

    const papelFinal = papel; // undefined = não está mudando
    const idsDepartamentos = Array.isArray(departamentoIds)
        ? departamentoIds.map((id) => parseId(id, 'departamentoId'))
        : undefined;

    if (
        papelFinal !== undefined &&
        PAPEIS_COM_DEPARTAMENTO.includes(papelFinal) &&
        (idsDepartamentos ? idsDepartamentos.length === 0 : false)
    ) {
        return res.status(400).json({ erro: 'Esse papel precisa de pelo menos um departamento' });
    }

    // Trava de segurança: impede desativar ou rebaixar o ÚLTIMO admin
    // ativo do sistema — sem essa checagem, um clique errado (não
    // existe confirmação nessa ação no painel) deixava o sistema sem
    // ninguém com acesso administrativo, sem ninguém pra reverter.
    // Estado anterior do usuário — buscado sempre (não só na trava de
    // admin abaixo) porque também é usado para compor, no log, uma
    // mensagem que descreve exatamente o que mudou (ver registrarEvento
    // no fim da função): sem isso, qualquer PUT virava a mesma frase
    // genérica "atualizou o usuário", mesmo para ações bem diferentes
    // como desativar x reativar.
    const alvoAntes = await prisma.usuario.findUnique({
        where: { id: alvoId },
        include: { departamentos: { select: { departamentoId: true } } },
    });

    const vaiDesativar = ativo === false;
    const vaiRebaixar = papel !== undefined && papel !== 'admin';
    if (vaiDesativar || vaiRebaixar) {
        if (alvoAntes?.papel === 'admin' && alvoAntes.ativo) {
            const outrosAdminsAtivos = await prisma.usuario.count({
                where: { papel: 'admin', ativo: true, id: { not: alvoId } },
            });
            if (outrosAdminsAtivos === 0) {
                return res.status(400).json({
                    erro: 'Não é possível desativar ou rebaixar o único administrador ativo do sistema.',
                });
            }
        }
    }

    const dados = {
        ...(nome !== undefined ? { nome } : {}),
        ...(nomeDeUsuario !== undefined ? { usuario: nomeDeUsuario.trim() || null } : {}),
        ...(matricula !== undefined ? { matricula: matricula?.trim() || null } : {}),
        ...(email !== undefined ? { email: email.trim() } : {}),
        ...(papel !== undefined ? { papel } : {}),
        ...(terminal !== undefined ? { terminal } : {}),
        ...(ativo !== undefined ? { ativo } : {}),
    };

    if (senha) {
        dados.senhaHash = await bcrypt.hash(senha, 10);
    }

    let usuario;
    try {
        usuario = await prisma.$transaction(async (tx) => {
            if (idsDepartamentos !== undefined) {
                // Substitui o conjunto inteiro — mais simples e seguro
                // do que tentar diff incremental, e o volume por usuário
                // é sempre pequeno (alguns departamentos, no máximo).
                await tx.usuarioDepartamento.deleteMany({ where: { usuarioId: alvoId } });
                if (idsDepartamentos.length > 0) {
                    await tx.usuarioDepartamento.createMany({
                        data: idsDepartamentos.map((departamentoId) => ({ usuarioId: alvoId, departamentoId })),
                    });
                }
            }
            return tx.usuario.update({
                where: { id: alvoId },
                data: dados,
                include: { departamentos: { include: { departamento: true } } },
            });
        });
    } catch (err) {
        if (err.code === 'P2002') {
            const mensagem = err.meta?.target?.includes('matricula')
                ? 'Essa matrícula já está em uso'
                : err.meta?.target?.includes('email')
                    ? 'Esse email já está em uso'
                    : 'Esse usuário já está em uso';
            registrarEvento({
                nivel: 'erro',
                origem: req.origemCliente,
                acao: 'atualizar_usuario',
                mensagem: `Falha ao atualizar usuário #${req.params.id}: ${mensagem.toLowerCase()}`,
                usuarioId: req.usuario.id,
                usuarioNome: req.usuario.nome,
                rota: `PUT /usuarios/${req.params.id}`,
            });
            return res.status(409).json({ erro: mensagem });
        }
        throw err;
    }

    // Monta uma descrição específica do que mudou, comparando o que
    // veio no body com o estado anterior (alvoAntes) — em vez de uma
    // frase genérica igual para qualquer PUT, o log passa a distinguir
    // por exemplo "desativou o acesso" de "reativou o acesso".
    const mudancas = [];
    if (ativo !== undefined && alvoAntes && ativo !== alvoAntes.ativo) {
        mudancas.push(ativo ? 'reativou o acesso' : 'desativou o acesso');
    }
    if (papel !== undefined && alvoAntes && papel !== alvoAntes.papel) {
        const papelAntes = ROTULOS_PAPEL[alvoAntes.papel] ?? alvoAntes.papel;
        const papelDepois = ROTULOS_PAPEL[papel] ?? papel;
        mudancas.push(`mudou o papel de ${papelAntes} para ${papelDepois}`);
    }
    if (terminal !== undefined && alvoAntes && terminal !== alvoAntes.terminal) {
        const terminalAntes = ROTULOS_TERMINAL[alvoAntes.terminal] ?? (alvoAntes.terminal ?? 'não definido');
        const terminalDepois = ROTULOS_TERMINAL[terminal] ?? terminal;
        mudancas.push(`mudou o terminal de ${terminalAntes} para ${terminalDepois}`);
    }
    if (email !== undefined && alvoAntes && email.trim() !== alvoAntes.email) {
        mudancas.push('alterou o email');
    }
    if (nomeDeUsuario !== undefined && alvoAntes) {
        const novoLogin = nomeDeUsuario.trim() || null;
        if (novoLogin !== alvoAntes.usuario) mudancas.push('alterou o login');
    }
    if (matricula !== undefined && alvoAntes) {
        const novaMatricula = matricula?.trim() || null;
        if (novaMatricula !== alvoAntes.matricula) mudancas.push('alterou a matrícula');
    }
    if (nome !== undefined && alvoAntes && nome !== alvoAntes.nome) {
        mudancas.push('alterou o nome');
    }
    if (idsDepartamentos !== undefined && alvoAntes) {
        const antesIds = (alvoAntes.departamentos ?? []).map((d) => d.departamentoId).sort((a, b) => a - b);
        const depoisIds = [...idsDepartamentos].sort((a, b) => a - b);
        const mudouDepartamentos = antesIds.length !== depoisIds.length
            || antesIds.some((id, i) => id !== depoisIds[i]);
        if (mudouDepartamentos) mudancas.push('alterou os departamentos');
    }
    if (senha) mudancas.push('redefiniu a senha');

    const descricaoMudancas = mudancas.length > 0 ? `: ${mudancas.join('; ')}` : '';

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'atualizar_usuario',
        mensagem: `${req.usuario.nome} atualizou o usuário "${usuario.nome}"${descricaoMudancas}`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `PUT /usuarios/${req.params.id}`,
    });

    res.json(paraResposta({ ...usuario, departamentos: usuario.departamentos.map((d) => d.departamento) }));
});


// GET /usuarios/equipe — versão enxuta de listar(), sem dados
// sensíveis (email/matrícula), escopada pelo(s) departamento(s) do
// usuário logado (admin continua vendo todos). Única rota deste
// controller que não exige papel admin — ver usuarios.routes.js.
const listarEquipe = asyncHandler(async (req, res) => {
    const where = temVisaoGlobal(req.usuario)
        ? { ativo: true }
        : {
              ativo: true,
              departamentos: { some: { departamentoId: { in: departamentosDoUsuario(req.usuario).map((id) => BigInt(id)) } } },
          };

    const usuarios = await prisma.usuario.findMany({
        where,
        select: { id: true, nome: true, papel: true },
        orderBy: { nome: 'asc' },
    });
    res.json(usuarios.map((u) => ({ id: u.id.toString(), nome: u.nome, papel: u.papel })));
});

module.exports = { listar, criar, atualizar, listarEquipe };
