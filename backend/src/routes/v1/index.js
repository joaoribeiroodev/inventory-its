// /api/v1 — Fase 1 da reformulação do app mobile (ver
// docs/construcao_app_mobile.md §6: "o contrato deve ser versionado,
// por exemplo /api/v1").
//
// Os recursos de domínio (Item, Departamento, Evento, Foto, Usuário)
// são exatamente os mesmos routers já usados pelo painel web em /api
// (ver routes/index.js) — /api/v1 não duplica essa lógica, só garante
// que o contrato já nasce versionado. O /api "clássico" continua
// existindo sem mudança nenhuma (o painel web não precisa migrar pra
// v1 nesta fase).
//
// router.use('/', fotos.routes) é o único caso que monta caminhos
// completos próprios (/itens/:id/fotos, /fotos/:id) em vez de um
// prefixo — ver fotos.routes.js.
const { Router } = require('express');

const router = Router();

router.use('/auth', require('../auth.routes'));
router.use('/itens', require('../itens.routes'));
router.use('/eventos', require('../eventos.routes'));
router.use('/departamentos', require('../departamentos.routes'));
router.use('/usuarios', require('../usuarios.routes'));
router.use('/logs', require('../logs.routes'));
router.use('/', require('../fotos.routes'));

// Exclusivo do app mobile novo — sem equivalente no /api clássico.
router.use('/mobile', require('../mobile.routes'));

module.exports = router;
