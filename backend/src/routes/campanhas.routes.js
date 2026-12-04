// Campanha de inventário (Fase 3, ver docs/construcao_app_mobile.md
// §10/§11 e campanhas.controller.js). Criação/fechamento/reabertura
// restritos a quem pode gerir operação (admin/gerencia/supervisor,
// mesmo corte usado em itens.routes.js pras ações de escrita mais
// sensíveis) — encarregado/operador só leem (consultam na tela de
// campanhas), a atribuição em si é decisão de supervisão.
const { Router } = require('express');
const { autenticar, autorizar } = require('../middlewares/auth');
const campanhas = require('../controllers/campanhas.controller');

const router = Router();

router.use(autenticar);

router.get('/', campanhas.listar);
router.get('/:id', campanhas.buscarPorId);
router.get('/:id/exportar/xlsx', campanhas.exportarXlsx);
router.post('/', autorizar('admin', 'gerencia', 'supervisor'), campanhas.criar);
router.post('/:id/fechar', autorizar('admin', 'gerencia', 'supervisor'), campanhas.fechar);
router.post('/:id/itens/:itemId/reabrir', autorizar('admin', 'gerencia', 'supervisor'), campanhas.reabrirItem);

module.exports = router;
