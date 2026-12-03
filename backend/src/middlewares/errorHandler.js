const { registrarEvento } = require('../utils/logger');

// Handler de erro central. Qualquer erro passado via next(err)
// (inclusive os capturados pelo asyncHandler) cai aqui.
//
// Além de responder ao cliente, TODO erro que passa por aqui é
// gravado no log do sistema (nivel=erro, origem=backend) — é essa
// captura automática e global que garante que nenhuma exceção do
// backend passa "despercebida" pelo monitoramento do admin, sem
// precisar lembrar de instrumentar cada rota manualmente.
function errorHandler(err, req, res, next) {
    console.error(err);

    // Erro conhecido de violação de UNIQUE do Prisma (ex: código
    // de item duplicado, email duplicado)
    if (err.code === 'P2002') {
        const mensagem = 'Já existe um registro com esse valor único';
        registrarEvento({
            nivel: 'erro',
            origem: 'backend',
            acao: 'violacao_unique',
            mensagem: `${mensagem} (${err.meta?.target})`,
            detalhes: err.stack,
            usuarioId: req.usuario?.id,
            usuarioNome: req.usuario?.nome,
            rota: `${req.method} ${req.originalUrl}`,
        });
        return res.status(409).json({
            erro: mensagem,
            campo: err.meta?.target,
        });
    }

    // Registro não encontrado (ex: PUT/DELETE num id que já foi
    // excluído por outra pessoa nesse meio-tempo) — sem isso virava
    // 500 genérico em vez de um 404 que a tela sabe mostrar.
    if (err.code === 'P2025') {
        const mensagem = 'Registro não encontrado';
        registrarEvento({
            nivel: 'aviso',
            origem: 'backend',
            acao: 'registro_nao_encontrado',
            mensagem: `${req.method} ${req.originalUrl} — ${mensagem}`,
            usuarioId: req.usuario?.id,
            usuarioNome: req.usuario?.nome,
            rota: `${req.method} ${req.originalUrl}`,
        });
        return res.status(404).json({ erro: mensagem });
    }

    // Violação de chave estrangeira (ex: departamentoNovoId/departamentoId
    // apontando pra um departamento que já foi excluído) — sem isso virava
    // 500 genérico em vez de um 400 explicando o que houve.
    if (err.code === 'P2003') {
        const mensagem = 'Referência inválida: um dos itens relacionados (departamento, usuário etc.) não existe mais';
        registrarEvento({
            nivel: 'erro',
            origem: 'backend',
            acao: 'violacao_referencia',
            mensagem: `${req.method} ${req.originalUrl} — ${mensagem} (${err.meta?.field_name ?? ''})`,
            detalhes: err.stack,
            usuarioId: req.usuario?.id,
            usuarioNome: req.usuario?.nome,
            rota: `${req.method} ${req.originalUrl}`,
        });
        return res.status(400).json({ erro: mensagem });
    }

    // Erro de upload de foto (multer) — tamanho/formato inválido.
    // Sem isso virava 500 genérico escondendo a mensagem real (ex:
    // "Formato de imagem não suportado") que a tela precisa mostrar.
    if (err.name === 'MulterError' || /formato de imagem/i.test(err.message || '')) {
        return res.status(400).json({ erro: err.message });
    }

    const status = err.status || 500;
    const mensagem = err.status ? err.message : 'Erro interno do servidor';

    registrarEvento({
        nivel: 'erro',
        origem: 'backend',
        acao: 'exception_nao_tratada',
        mensagem: `${req.method} ${req.originalUrl} — ${mensagem}`,
        detalhes: err.stack,
        usuarioId: req.usuario?.id,
        usuarioNome: req.usuario?.nome,
        rota: `${req.method} ${req.originalUrl}`,
    });

    res.status(status).json({ erro: mensagem });
}

module.exports = { errorHandler };
