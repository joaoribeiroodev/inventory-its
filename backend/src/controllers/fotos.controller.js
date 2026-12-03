const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { parseId } = require('../utils/parseId');
const { registrarEvento } = require('../utils/logger');
const { podeOperarDepartamento } = require('../utils/escopoAcesso');

const TIPOS_VALIDOS = ['cadastro', 'confirmacao'];

// POST /itens/:id/fotos — multipart/form-data, campo "foto" (ver
// rota) + campo "tipo" ("cadastro" ou "confirmacao" — ver model Foto
// no schema.prisma). Substitui a bipagem de etiqueta como mecanismo
// de confirmação: "confirmacao" é a evidência usada pelo Modo
// Auditoria de Departamento; "cadastro" é só a foto de referência do
// item, atualizável a qualquer momento.
const enviar = asyncHandler(async (req, res) => {
    const itemId = parseId(req.params.id);
    const tipo = req.body.tipo;

    if (!req.file) {
        return res.status(400).json({ erro: 'Envie uma imagem no campo "foto"' });
    }
    if (!TIPOS_VALIDOS.includes(tipo)) {
        return res.status(400).json({ erro: 'Tipo de foto inválido (use "cadastro" ou "confirmacao")' });
    }

    const item = await prisma.item.findUnique({ where: { id: itemId } });
    if (!item) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }
    if (!podeOperarDepartamento(req.usuario, item.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esse departamento' });
    }

    const foto = await prisma.foto.create({
        data: {
            itemId,
            usuarioId: parseId(req.usuario.id, 'usuarioId'),
            tipo,
            // Caminho servido estaticamente (ver app.js — "/uploads").
            // Guardar só o nome do arquivo não bastaria pra montar a
            // URL completa no cliente; guardar a URL absoluta aqui
            // prenderia ao domínio de hoje. Meio-termo: caminho
            // relativo à própria API.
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

    res.status(201).json(foto);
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

module.exports = { enviar, excluir, TIPOS_VALIDOS };
