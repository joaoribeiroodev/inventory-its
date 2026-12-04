const { Router } = require('express');
const { autenticar, autorizar } = require('../middlewares/auth');
const operacoesMobile = require('../controllers/operacoesMobile.controller');

const router = Router();

router.use(autenticar);
router.use(autorizar('admin', 'gerencia', 'supervisor'));

router.get('/', operacoesMobile.listar);

module.exports = router;
