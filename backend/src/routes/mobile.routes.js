// Endpoints exclusivos do app mobile novo (ver
// docs/construcao_app_mobile.md §6 e mobile.controller.js) — só
// existem sob /api/v1 (ver routes/v1/index.js), não no /api clássico,
// porque não têm equivalente no painel web.
const { Router } = require('express');
const { autenticar } = require('../middlewares/auth');
const mobile = require('../controllers/mobile.controller');

const router = Router();

router.use(autenticar);

router.get('/bootstrap', mobile.bootstrap);
router.get('/sync', mobile.sync);
router.post('/operations', mobile.operations);

module.exports = router;
