const { Router } = require('express');

const router = Router();

router.use('/auth', require('./auth.routes'));
router.use('/itens', require('./itens.routes'));
router.use('/eventos', require('./eventos.routes'));
router.use('/departamentos', require('./departamentos.routes'));
router.use('/usuarios', require('./usuarios.routes'));
router.use('/logs', require('./logs.routes'));

module.exports = router;
