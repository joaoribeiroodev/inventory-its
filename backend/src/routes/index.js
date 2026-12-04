const { Router } = require('express');

const router = Router();

router.use('/auth', require('./auth.routes'));
router.use('/itens', require('./itens.routes'));
router.use('/eventos', require('./eventos.routes'));
router.use('/departamentos', require('./departamentos.routes'));
router.use('/usuarios', require('./usuarios.routes'));
router.use('/logs', require('./logs.routes'));
// Rotas de foto montam seus próprios caminhos completos
// (/itens/:id/fotos, /fotos/:id) — ver fotos.routes.js.
router.use('/', require('./fotos.routes'));
// Fase 3 do app mobile (ver docs/construcao_app_mobile.md §9/§11) —
// exclusivas do painel web, sem equivalente no /api/v1 do app.
router.use('/campanhas', require('./campanhas.routes'));
router.use('/dispositivos', require('./dispositivos.routes'));
router.use('/mobile-operacoes', require('./operacoesMobile.routes'));
router.use('/telemetria', require('./telemetria.routes'));

module.exports = router;
