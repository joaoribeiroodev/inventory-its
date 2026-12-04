const { Router } = require('express');
const { autenticar, autorizar } = require('../middlewares/auth');
const dispositivos = require('../controllers/dispositivos.controller');

const router = Router();

router.use(autenticar);

router.get('/', autorizar('admin', 'gerencia', 'supervisor'), dispositivos.listar);
router.post('/:id/revogar', autorizar('admin', 'gerencia'), dispositivos.revogar);

module.exports = router;
