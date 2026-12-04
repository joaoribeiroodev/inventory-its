const { Router } = require('express');
const { autenticar, autorizar } = require('../middlewares/auth');
const telemetria = require('../controllers/telemetria.controller');

const router = Router();

router.use(autenticar);
router.use(autorizar('admin'));

router.get('/', telemetria.listar);

module.exports = router;
