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

module.exports = router;
