// Endpoints exclusivos do app mobile novo (ver
// docs/construcao_app_mobile.md §6 e mobile.controller.js) — só
// existem sob /api/v1 (ver routes/v1/index.js), não no /api clássico,
// porque não têm equivalente no painel web.
const { Router } = require('express');
const { autenticar } = require('../middlewares/auth');
const { verificarVersaoMinima, verificarDispositivoRevogado } = require('../middlewares/mobileContrato');
const mobile = require('../controllers/mobile.controller');

const router = Router();

router.use(autenticar);
// Fase 3 (doc §8): versão mínima + revogação de dispositivo, ver
// mobileContrato.js — os dois são no-op se o cliente não mandar os
// headers novos (X-App-Version / X-Dispositivo-Id).
router.use(verificarVersaoMinima(mobile.VERSAO_MINIMA_APP));
router.use(verificarDispositivoRevogado);

router.get('/bootstrap', mobile.bootstrap);
router.get('/sync', mobile.sync);
router.post('/operations', mobile.operations);
// Fase 3 (doc §10): progresso da campanha atual do usuário logado.
router.get('/campanha-atual', mobile.campanhaAtual);

module.exports = router;
