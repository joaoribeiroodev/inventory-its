const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { parseId } = require('../utils/parseId');
const { registrarEvento } = require('../utils/logger');
const { podeOperarDepartamento } = require('../utils/escopoAcesso');
const { assinarUrlFoto } = require('../utils/assinaturaFoto');

const TIPOS_VALIDOS = ['cadastro', 'confirmacao'];

// Middleware que roda ANTES do multer (ver fotos.routes.js) — achado
// de auditoria 04/12/2026: antes, o multer já gravava o arquivo em
// disco e só DEPOIS o controller checava se o usuário tinha acesso
// ao departamento do item — ou seja, qualquer conta autenticada
// conseguia fazer o servidor escrever um arquivo em disco mesmo sem
// permissão nenhuma sobre aquele item (só não virava um registro no
// banco). Agora a checagem de item/departamento acontece primeiro; o
// multer (e a gravação em disco) só roda se passar daqui.
const autorizarUploadFoto = asyncHandler(async (req, res, next) => {
    const itemId = parseId(req.params.id);

    const item = await prisma.item.findUnique({ where: { id: itemId } });
    if (!item) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }
    if (!podeOperarDepartamento(req.usuario, item.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esse departamento' });
    }

    req.itemAutorizado = item; // evita buscar de novo em enviar()
    next();
});

// POST /itens/:id/fotos — multipart/form-data, campo "foto" (ver
// rota) + campo "tipo" ("cadastro" ou "confirmacao" — ver model Foto
// no schema.prisma). Substitui a bipagem de etiqueta como mecanismo
// de confirmação: "confirmacao" é a evidência usada pelo Modo
// Auditoria de Departamento; "cadastro" é só a foto de referência do
// item, atualizável a qualquer momento.
const enviar = asyncHandler(async (req, res) => {
    const tipo = req.body.tipo;
    const item = req.itemAutorizado; // já validado por autorizarUploadFoto() (ver rota)
    const itemId = item.id;

    if (!req.file) {
        return res.status(400).json({ erro: 'Envie uma imagem no campo "foto"' });
    }
    if (!TIPOS_VALIDOS.includes(tipo)) {
        return res.status(400).json({ erro: 'Tipo de foto inválido (use "cadastro" ou "confirmacao")' });
    }

    const foto = await prisma.foto.create({
        data: {
            itemId,
            usuarioId: parseId(req.usuario.id, 'usuarioId'),
            tipo,
            // Caminho servido via rota assinada (ver app.js e
            // utils/assinaturaFoto.js) — guardamos o caminho RELATIVO
            // cru no banco (sem assinatura, que expira); a assinatura é
            // calculada na hora de responder ao cliente (ver
            // assinarUrlFoto(), usado aqui e em itens.controller.js),
            // nunca persistida, porque teria que ser recalculada de
            // qualquer forma quando expirasse.
            url: `/uploads/${req.file.filename}`,
        },
    });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: tipo === 'confirmacao' ? 'foto_confirmacao' : 'foto_cadastro',
        mensagem: `${req.usuario.nome} enviou uma foto de ${tipo} para o item "${item.descricao}"`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `POST /itens/${req.params.id}/fotos`,
    });

    res.status(201).json({ ...foto, url: assinarUrlFoto(foto.url) });
});

// DELETE /fotos/:id — remove o registro (e o arquivo em disco).
// Qualquer papel com acesso ao departamento do item pode remover
// uma foto errada/borrada; não é uma ação "destrutiva de sistema"
// no mesmo nível de excluir item.
const excluir = asyncHandler(async (req, res) => {
    const fotoId = parseId(req.params.id);

    const foto = await prisma.foto.findUnique({ where: { id: fotoId }, include: { item: true } });
    if (!foto) {
        return res.status(404).json({ erro: 'Foto não encontrada' });
    }
    if (!podeOperarDepartamento(req.usuario, foto.item.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esse departamento' });
    }

    await prisma.foto.delete({ where: { id: fotoId } });

    const fs = require('fs');
    const path = require('path');
    const { PASTA_UPLOADS } = require('../utils/uploadFotos');
    const nomeArquivo = path.basename(foto.url);
    fs.unlink(path.join(PASTA_UPLOADS, nomeArquivo), () => {}); // best-effort

    res.status(204).end();
});

module.exports = { autorizarUploadFoto, enviar, excluir, TIPOS_VALIDOS };
